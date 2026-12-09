import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { DeviceSelector, FridgeService } from './service.js';

const deviceFields = {
  deviceId: z.string().trim().min(1).max(128).optional(),
  deviceName: z.string().trim().min(1).max(200).optional(),
};

function selector(args: { deviceId?: string | undefined; deviceName?: string | undefined }): DeviceSelector {
  const selected: DeviceSelector = {};
  if (args.deviceId) selected.deviceId = args.deviceId;
  if (args.deviceName) selected.deviceName = args.deviceName;
  return selected;
}

function jsonResult(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : 'Request failed.';
  return { isError: true as const, content: [{ type: 'text' as const, text: message }] };
}

export function buildMcpServer(service: FridgeService): McpServer {
  const server = new McpServer({
    name: 'govee-fridge',
    version: '1.0.0',
  });

  server.registerTool(
    'list_thermometers',
    {
      title: 'List thermometers',
      description:
        'List Govee devices on this account that report temperature, including the H5179 fridge thermometer. Returns name, sku, and device id.',
      inputSchema: z.object({}),
    },
    async () => {
      try {
        return jsonResult({ thermometers: await service.listThermometers() });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'get_fridge_status',
    {
      title: 'Fridge status',
      description:
        'Read the fridge thermometer. Returns Celsius, Fahrenheit, humidity, online state, when the reading was fetched, and a verdict: ok, cold, warm, offline, or unavailable. ok means the temperature is inside the configured band, which defaults to 0–5°C.',
      inputSchema: z.object(deviceFields),
    },
    async (args) => {
      try {
        return jsonResult(await service.getStatus(selector(args)));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'get_reading_history',
    {
      title: 'Fridge history',
      description:
        'Return fridge readings this server has stored, newest first. hours limits how far back to look and defaults to 24.',
      inputSchema: z.object({
        ...deviceFields,
        hours: z.number().int().min(1).max(8760).optional(),
      }),
    },
    async (args) => {
      try {
        const readings = await service.getHistory(selector(args), args.hours ?? 24);
        return jsonResult({ hours: args.hours ?? 24, readings });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerResource(
    'fridge-latest',
    'govee://fridge/latest',
    {
      title: 'Latest fridge reading',
      description: 'The latest fridge temperature, humidity, and verdict as JSON.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const status = await service.getStatus();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(status, null, 2),
          },
        ],
      };
    },
  );

  return server;
}
