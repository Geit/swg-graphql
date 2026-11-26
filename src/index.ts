import 'reflect-metadata';
import { createServer } from 'http';
import { randomBytes } from 'crypto';

import express, { ErrorRequestHandler } from 'express';
import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginInlineTrace } from '@apollo/server/plugin/inlineTrace';
import { expressMiddleware } from '@as-integrations/express5';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { execute, GraphQLError } from 'graphql';
import { buildSchema, NonEmptyArray } from 'type-graphql';
import { Container } from 'typedi';
import { WebSocketServer } from 'ws';
import { useServer } from 'graphql-ws/lib/use/ws';
import cors from 'cors';
import { json } from 'body-parser';
import { ExpressAdapter } from '@bull-board/express';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { mergeWith } from 'lodash';
import { ZodError } from 'zod';
import { glob } from 'glob';

import {
  PORT,
  DISABLE_AUTH,
  WS_PER_MESSAGE_DEFLATE,
  WS_DEFLATE_LEVEL,
  WS_DEFLATE_CONCURRENCY,
  ORA_QUERY_TIMEOUT_MS,
} from './config';
import { checkKibanaToken } from './context/kibana-auth';
import { ContextType } from './context/types';
import { getRequestContext } from './context';
import { Module, ModuleExports } from './moduleTypes';
import { AccountService } from './services/AccountService';
import { setInProcessGqlSchema } from './services/inProcessGqlClient';
import { withDbCallTimeout } from './services/dbCallTimeout';
import { isPresent } from './utils/utility-types';
import { customAuthChecker, installAuthRegistry } from './auth';
import { loadApiKeys } from './context/api-key-auth';

const GQL_PATH = '/graphql' as const;

function concatIfArray<T>(objValue: T, srcValue: T) {
  if (Array.isArray(objValue)) {
    return objValue.concat(srcValue);
  }
}

const findAndLoadModules = async () => {
  const moduleEntryPoints = await glob('modules/**/index.module.{ts,js}', { cwd: __dirname });
  const importPromises = moduleEntryPoints.map(entry => import(`./${entry}`).then(m => m.default as Module));

  const importedModules = await Promise.all(importPromises);

  const moduleResults = await Promise.all(importedModules.map(bootstrapModule => bootstrapModule()));
  const validModules = moduleResults.filter(isPresent);

  validModules.forEach(vm => {
    console.log(`Loaded module: ${vm.moduleName}`);
  });

  return validModules;
};

async function bootstrap() {
  const app = express();
  const httpServer = createServer(app);

  const websocketAuthTokens = new Set();

  app.post('/websocket_auth', async (req, res) => {
    if (!req.headers.authorization) {
      console.log('No auth header on /websocket_auth, 404ing');
      return res.status(401).end();
    }

    await checkKibanaToken(req.headers.authorization);

    const authToken = randomBytes(32).toString('hex');
    websocketAuthTokens.add(authToken);

    console.log('Auth token added to GQL Memory');

    res.json({ authToken });
  });

  app.use(
    cors({
      origin: process.env.NODE_ENV !== 'production',
      maxAge: 60 * 60,
    })
  );
  app.use(json({ limit: '1MB' }));

  const modules = await findAndLoadModules();

  installAuthRegistry(modules.flatMap(m => (m.auth ? [m.auth] : [])));
  loadApiKeys();

  const moduleShutdowns = modules.map(m => m.shutdown).filter(isPresent);

  const {
    queues: moduleQueues,
    resolvers: moduleResolvers,
    routes: moduleRouters,
  } = modules.reduce((acc, cur) => {
    return mergeWith(acc, cur, concatIfArray);
  }, {} as ModuleExports);

  if (moduleQueues) {
    const bullExpressAdapter = new ExpressAdapter();
    bullExpressAdapter.setBasePath('/admin/queues');

    createBullBoard({
      queues: moduleQueues.map(q => new BullMQAdapter(q)),
      serverAdapter: bullExpressAdapter,
    });
    app.use('/admin/queues', bullExpressAdapter.getRouter());
  }

  // Build the schema by pulling in all the resolvers from the resolvers folder
  const resolvers: NonEmptyArray<string> = [
    `${__dirname}/resolvers/!(*.test).{js,ts}`,
    ...(moduleResolvers?.flatMap(mr => mr) ?? []),
  ];

  const schema = await buildSchema({
    resolvers,
    container: Container,
    authChecker: customAuthChecker,
  });

  setInProcessGqlSchema(schema);

  // Create the GraphQL server
  const server = new ApolloServer<ContextType>({
    schema,
    plugins: [
      ApolloServerPluginInlineTrace(),
      ApolloServerPluginDrainHttpServer({ httpServer }),
      {
        // eslint-disable-next-line require-await
        async serverWillStart() {
          return {
            async drainServer() {
              await websocketServer.dispose();
            },
          };
        },
      },
      ApolloServerPluginLandingPageLocalDefault({
        includeCookies: true,
        embed: true,
      }),
    ],
  });

  await server.start();

  app.use(
    GQL_PATH,
    // Database time limit for the whole request. Must come after the body parser.
    (_req, _res, next) => withDbCallTimeout(ORA_QUERY_TIMEOUT_MS, next),
    expressMiddleware(server, {
      context: getRequestContext,
    })
  );

  app.use(async (req, res, next) => {
    try {
      await getRequestContext({ req, res });
    } catch (err) {
      if (err instanceof GraphQLError) {
        res.status(403);
        return next(err.message);
      }

      return next(err);
    }
    return next();
  });

  for (const router of moduleRouters ?? []) {
    app.use(router);
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ZodError) {
      const message = err.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('\n');

      res.status(400).json({
        message,
      });
      return;
    }
    const { status } = err;

    console.error(err);
    res.status(status || 500).json({
      message: 'Unexpected server error',
    });
  };

  app.use(errorHandler);

  const wsServer = new WebSocketServer({
    server: httpServer,
    path: GQL_PATH,
    // Low level and a concurrency limit: ws warns of zlib memory fragmentation under concurrent load
    perMessageDeflate: WS_PER_MESSAGE_DEFLATE
      ? {
          zlibDeflateOptions: { level: WS_DEFLATE_LEVEL },
          clientNoContextTakeover: true,
          threshold: 1024,
          concurrencyLimit: WS_DEFLATE_CONCURRENCY,
        }
      : false,
  });

  // Passing in an instance of a GraphQLSchema and
  // telling the WebSocketServer to start listening
  const websocketServer = useServer<{ authToken?: string }, { authToken: string }>(
    {
      schema,
      // Database time limit for queries and mutations; subscription events aren't limited.
      execute: args => withDbCallTimeout(ORA_QUERY_TIMEOUT_MS, () => execute(args)),
      context: ctx => {
        if (DISABLE_AUTH) return;

        const { connectionParams } = ctx;

        if (!connectionParams || !('authToken' in connectionParams) || !connectionParams.authToken) {
          throw new GraphQLError('Missing auth token!', {
            extensions: {
              code: 'FORBIDDEN',
              myExtension: 'swg-graphql-websockets',
            },
          });
        }
        if (!websocketAuthTokens.has(connectionParams.authToken)) {
          throw new GraphQLError('Not authorised to use websockets!', {
            extensions: {
              code: 'FORBIDDEN',
              myExtension: 'swg-graphql-websockets',
            },
          });
        }

        return { authToken: connectionParams.authToken };
      },
      onDisconnect(ctx) {
        if (ctx && 'authToken' in ctx) websocketAuthTokens.delete(ctx.authToken);
      },
    },
    wsServer
  );

  // Pre-warm the station ID -> account name cache
  Container.get(AccountService)
    .primeAllAccountNames()
    .then(() => console.log('Account name cache primed'))
    .catch(err => console.error('Failed to prime account name cache:', err));

  // Graceful shutdown
  const shutdown = () => {
    console.log('Received shutdown signal, cleaning up...');
    setTimeout(() => {
      console.log('Shutdown timed out, forcing exit');
      process.exit(1);
    }, 10_000).unref();
    Promise.all(moduleShutdowns.map(fn => fn()))
      .then(() => {
        httpServer.close(() => {
          console.log('Shutdown complete');
          process.exit(0);
        });
        return undefined;
      })
      .catch(err => {
        console.error('Error during shutdown:', err);
        process.exit(1);
      });
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  // Start the server on the port specified in the config.
  httpServer.listen(PORT, () => console.log(`Server is now running on http://localhost:${PORT}${GQL_PATH}`));
}

bootstrap();
