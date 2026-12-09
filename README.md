# Govee fridge MCP

An MCP server for a [Govee H5179](https://eu.govee.com/products/wi-fi-thermo-hygrometer) Wi-Fi thermo-hygrometer. Point it at the thermometer in a fridge and ask for the temperature. The server calls [Govee's official cloud API](https://developer.govee.com/reference/get-devices-status) with an API key, so it can run anywhere that can reach the internet. It does not join the summer-house Wi-Fi.

The H5179 reports over 2.4 GHz Wi-Fi. Its range in the manual is about −20°C to 60°C (±0.3°C) and 0–99% relative humidity.

## Set the API key

In the Govee Home app open Profile, then Settings, then **Apply for API Key**. Govee emails the key to the address on the account. Each account has one key; applying again replaces the previous one.

Put the key in the environment of the process that starts the server. Do not commit it.

```bash
export GOVEE_API_KEY="the-key-from-the-email"
```

[`.env.example`](.env.example) lists the other settings. Copy it to a file that stays outside git if you want them in one place, and load that file yourself. This package does not read a `.env` file.

H5179 temperature values from this API are Fahrenheit and do not include a unit. The server converts them to Celsius as well. If your account already returns Celsius, set `GOVEE_TEMP_UNIT=celsius`.

When the account has one thermometer, that device is the fridge. With more than one, set `GOVEE_DEVICE_ID` or `GOVEE_DEVICE_NAME`. The safe band defaults to 0–5°C. UK food guidance is to keep a fridge at or below 5°C. Change it with `FRIDGE_MIN_C` and `FRIDGE_MAX_C`.

Some accounts receive the H5179 in the device list and then an empty temperature. The status verdict is `unavailable` in that case, and the raw absence is not turned into a number.

## Run it

Node.js 22.13 or newer.

```bash
npm install
npm test
node dist/cli.js
```

`node dist/cli.js` prints one reading and exits 0 when the verdict is `ok`. Any other verdict exits 1. A missing key or a failed request exits 2. A cron job can use that.

```bash
node dist/index.js
```

That starts the MCP server on stdio and polls Govee every 10 minutes. Each reading that includes a temperature is appended to `data/readings.sqlite`. The API key is not written there. The directory is created with permissions limited to the current user. Node may print one stderr line that its built-in SQLite module is experimental. That line is a log, not an MCP message, and the readings are still stored.

Cursor can launch it from MCP settings:

```json
{
  "mcpServers": {
    "govee-fridge": {
      "command": "node",
      "args": ["/absolute/path/to/govee-fridge-mcp/dist/index.js"],
      "env": {
        "GOVEE_API_KEY": "the-key-from-the-email"
      }
    }
  }
}
```

### Tools

- `list_thermometers` lists devices that report temperature.
- `get_fridge_status` returns °C, °F, humidity, whether the device is online, when the reading was fetched, and a verdict.
- `get_reading_history` returns stored samples, newest first. Pass `hours` to choose the window. The default is 24.

Verdicts:

- `ok` means the temperature is inside the band
- `cold` and `warm` mean it is outside the band
- `offline` means Govee reported the device offline; the last number is still included
- `unavailable` means Govee sent no temperature

The resource `govee://fridge/latest` is the same snapshot as JSON.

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
