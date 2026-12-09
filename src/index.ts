#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { ConfigError, loadConfig } from './config.js';
import { GoveeClient } from './govee.js';
import { ReadingHistory } from './history.js';
import { startHttpServer } from './http.js';
import { buildMcpServer } from './mcp.js';
import { FridgeService, startPoller } from './service.js';

const HELP = `govee-fridge-mcp

Reads Govee thermometers on the official cloud API. Any device that
reports sensorTemperature can be selected. The safe band defaults to a fridge.

  node dist/index.js          MCP server on stdio
  node dist/index.js --http   MCP server on http://127.0.0.1:$GOVEE_HTTP_PORT/mcp
  node dist/cli.js            print one reading and exit

Set GOVEE_API_KEY in the environment. See .env.example.
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return;
  }
  const http = args.includes('--http');
  if (args.some((arg) => arg !== '--http')) {
    console.error('Unknown argument. Use --http or --help.');
    process.exit(2);
  }

  const config = loadConfig(process.env);
  const history = new ReadingHistory(config.dataDir);
  const service = new FridgeService(config, new GoveeClient(config.apiKey), history);
  const stop = startPoller(service, config.pollIntervalMs, console.error, config.apiKey);

  const shutdown = () => {
    stop();
    history.close();
  };

  if (http) {
    const server = startHttpServer(service, config.httpPort);
    server.on('error', (error: NodeJS.ErrnoException) => {
      console.error(error.message);
      shutdown();
      process.exit(2);
    });
    console.error(`govee-fridge-mcp listening on http://127.0.0.1:${config.httpPort}/mcp`);
    const close = () => {
      shutdown();
      server.close();
      process.exit(0);
    };
    process.on('SIGINT', close);
    process.on('SIGTERM', close);
    return;
  }

  serveStdio(() => {
    const server = buildMcpServer(service);
    server.server.onclose = shutdown;
    return server;
  });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error('govee-fridge-mcp failed to start.');
  }
  process.exit(2);
});
