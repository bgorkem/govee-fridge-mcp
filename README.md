# Govee thermometer MCP

An MCP server for Govee thermometers and thermo-hygrometers on [Govee's official cloud API](https://developer.govee.com/reference/get-devices-status). It was first used for an [H5179](https://eu.govee.com/products/wi-fi-thermo-hygrometer) in a fridge, and the same calls work for any other device the account API lists with a `sensorTemperature` capability. A fridge is the default comparison (0–5°C). Point it at a room, cellar, or incubator by changing the safe band.

The server uses an API key, so it can run anywhere that can reach the internet. It does not join the Wi-Fi network the sensor is on.

## Which devices

`list_thermometers` returns every device on the account whose capabilities include `sensorTemperature`. Humidity is included when the device also reports `sensorHumidity`. The model number (`sku`) and device id come from Govee. H5179 is one of those models. Others that show up in the same device list work the same way.

A sensor that never appears in the developer API is out of reach. That includes Bluetooth-only sensors that the Govee Home app reads locally and that the cloud device list does not return.

The state payload does not say whether `sensorTemperature` is Fahrenheit or Celsius. The default is Fahrenheit, which matches the H5179 and other thermometer models that send a Fahrenheit number with no unit. If a reading is about 1.8 times too high, set `GOVEE_TEMP_UNIT=celsius`. One process uses one unit for every device it reads.

Some accounts list a thermometer and then return an empty temperature. The verdict is `unavailable`, and the server does not invent a number. That has shown up for some H5179 accounts and can happen for other models too.

## Set the API key

In the Govee Home app open Profile, then Settings, then **Apply for API Key**. Govee emails the key to the address on the account. Each account has one key; applying again replaces the previous one.

Put the key in the environment of the process that starts the server. Do not commit it.

```bash
export GOVEE_API_KEY="the-key-from-the-email"
```

[`.env.example`](.env.example) lists the other settings. Copy it to a file that stays outside git if you want them in one place, and load that file yourself. This package does not read a `.env` file.

When the account has one thermometer, that device is the one the tools read. With more than one, set `GOVEE_DEVICE_ID` or `GOVEE_DEVICE_NAME`, or pass `deviceId` or `deviceName` on a tool call. The safe band defaults to 0–5°C, which matches UK guidance to keep a fridge at or below 5°C. For a room or another space, set `FRIDGE_MIN_C` and `FRIDGE_MAX_C` to the range you care about. A reading inside the band is `ok`.

## Run it

Node.js 22.13 or newer.

### From npm

```bash
npx -y govee-fridge-mcp
```

That starts the MCP server on stdio. One reading, without leaving the server running:

```bash
npx -y --package govee-fridge-mcp govee-fridge-check
```

The check command exits 0 when the verdict is `ok`, 1 for any other verdict, and 2 when the key is missing or the request fails.

Cursor can launch the published package:

```json
{
  "mcpServers": {
    "govee-fridge": {
      "command": "npx",
      "args": ["-y", "govee-fridge-mcp"],
      "env": {
        "GOVEE_API_KEY": "the-key-from-the-email"
      }
    }
  }
}
```

### From a checkout

```bash
npm install
npm test
node dist/cli.js
node dist/index.js
```

`node dist/cli.js` is the same one-shot check. `node dist/index.js` is the stdio server. Either way, a long-running server polls Govee every 10 minutes. Each reading that includes a temperature is appended to `data/readings.sqlite`. The API key is not written there. The directory is created with permissions limited to the current user. Node may print one stderr line that its built-in SQLite module is experimental. That line is a log, not an MCP message, and the readings are still stored.

To launch a checkout from Cursor, use `node` and the absolute path to `dist/index.js` instead of `npx`.

### Tools

- `list_thermometers` lists every Govee device on the account that reports temperature, with name, sku, and device id.
- `get_fridge_status` reads one of those devices. With no arguments it uses the only thermometer, or `GOVEE_DEVICE_ID` / `GOVEE_DEVICE_NAME` when several exist. Pass `deviceId` or `deviceName` to choose another. It returns °C, °F, humidity, whether the device is online, when the reading was fetched, and a verdict.
- `get_reading_history` returns stored samples for that device, newest first. Pass `hours` to choose the window. The default is 24.

Verdicts:

- `ok` means the temperature is inside the band
- `cold` and `warm` mean it is outside the band
- `offline` means Govee reported the device offline; the last number is still included
- `unavailable` means Govee sent no temperature

The resource `govee://fridge/latest` is the same snapshot as JSON for the configured device.

Tool calls reuse a reading fetched in the last 60 seconds. Govee allows 30 device-state requests per minute per device and 30 device-list requests per minute per account, plus a daily cap. The 10-minute poll stays under those limits. A 429 response is retried once when `Retry-After` is at most a minute, and otherwise the last stored reading is returned with a note.

### HTTP

```bash
node dist/index.js --http
```

Listens on `127.0.0.1` and port 8741 (override with `GOVEE_HTTP_PORT`). The MCP endpoint is `http://127.0.0.1:8741/mcp`. It does not listen on other interfaces. Requests whose `Host` is not loopback are refused, which blocks a web page from reaching the process through DNS rebinding. A state-changing request that sends `Sec-Fetch-Site` with a value other than `same-origin` or `none` is refused. A request that simply omits that header is allowed, so local MCP clients keep working.

## Security

- The API key is read from the environment and is redacted if it ever appears in an error string.
- Requests go only to `https://openapi.api.govee.com`. Redirects are not followed, so the key is not sent to another host.
- The SQLite file stores temperatures, not the key. Tool arguments cannot choose the file path.
- This repository is public. Do not open a pull request or issue that contains a key, a device id you consider private, or a reading you do not want published.

## Development

```bash
npm test
npm run typecheck
```

Tests use recorded responses. They do not call Govee and do not need a key.
