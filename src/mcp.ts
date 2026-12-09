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
        'List every Govee device on this account that reports sensorTemperature. Works for the H5179 and any other thermometer the official cloud API returns. Each entry has name, sku, and device id.',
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
      title: 'Thermometer status',
      description:
        'Read one Govee thermometer from the official cloud API. Omit deviceId and deviceName to use the only thermometer, or the device named by GOVEE_DEVICE_ID or GOVEE_DEVICE_NAME. Returns Celsius, Fahrenheit, humidity, online state, when the reading was fetched, and a verdict: ok, cold, warm, offline, or unavailable. ok means the temperature is inside the configured band, which defaults to 0–5°C.',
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
      title: 'Thermometer history',
      description:
        'Return readings this server has stored for one Govee thermometer, newest first. The device is chosen the same way as get_fridge_status. hours limits how far back to look and defaults to 24.',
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
      title: 'Latest thermometer reading',
      description: 'The latest temperature, humidity, and verdict for the configured Govee thermometer, as JSON.',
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
