# Command line

English | [简体中文](command-line.zh-CN.md)

The app comes with `antigravity-agent-cli`, for scripts and status bars. It only reads the data this app has saved and the conversations on this computer. It doesn't go online, and it never prints sign-ins.

## Location

| OS | Path |
|---|---|
| Windows | `%LOCALAPPDATA%\Antigravity Agent\antigravity-agent-cli.exe` |
| macOS | `/Applications/Antigravity Agent.app/Contents/MacOS/antigravity-agent-cli` |
| Linux (deb) | `/usr/bin/antigravity-agent-cli` |

On Windows and macOS, it isn't added to `PATH`. If you use it often, add it yourself or create an alias. The one inside the AppImage can't be used directly.

## Quota

```sh
antigravity-agent-cli quota
antigravity-agent-cli quota --json
```

Shows the result of the app's last check and doesn't check again, so the numbers can be old if the app isn't running. Models hidden in the settings aren't listed. Email addresses are left out unless you add `--emails`.

The JSON output:

```json
{
  "version": 1,
  "accounts": [
    {
      "id": "b01f4f0e-0000-4000-8000-000000000000",
      "name": "Work",
      "plan": "Google AI Pro",
      "paused": false,
      "problem": null,
      "checkedAt": 1797998796,
      "limits": [
        {
          "models": "Gemini Models",
          "window": "weekly",
          "remaining": 0.79,
          "resetsAt": "2026-12-29T07:59:02Z",
          "runsOutAt": null,
          "weekUsedUp": false
        }
      ]
    }
  ]
}
```

- `id` stays the same when an account is renamed, so you can use it to tell accounts with the same name apart.
- `remaining` goes from 0 to 1. It is `null` if the limit was reset after the last check.
- `checkedAt` and `runsOutAt` are seconds since 1970. `runsOutAt` estimates when the quota runs out at the recent pace, and is `null` if it should last until the reset.
- `weekUsedUp` is `true` on a 5-hour limit when the weekly quota of the same models is used up. The limit can't be used then, whatever `remaining` says.
- `problem` is why the last check failed, such as `signed_out`. `wrong_account` means that `agy` is signed in to another Google account. The numbers are then from before that change.
- New fields may be added. `version` goes up when an existing field changes its meaning.

## Usage

```sh
antigravity-agent-cli usage
antigravity-agent-cli usage 7
antigravity-agent-cli usage 30 --json
```

Without a number it shows today. `7` means the last 7 days, including today. The numbers come from the conversations on this computer and match the Usage page in the app. Costs are what the tokens would cost at API prices, in US dollars. Around a clock change, the start of a day can be off by an hour.

In the JSON output, `total` is the sum and `lines` lists each account and model. Each of them has:

- `input`, `cached`, `output`: token counts. `input` doesn't include cached tokens.
- `cost`: the API cost, or `null` if no price is known. If `partly` is `true`, the price of some models isn't known and the cost is too low.
- `account`, `accountId` and `model`, only in `lines`. `account` is `null` for removed accounts.

## Tasks

```sh
antigravity-agent-cli tasks
antigravity-agent-cli tasks --json
```

Lists what `agy` is working on, with tasks waiting for you first. Finished tasks aren't listed. This also works while the app isn't running. In the JSON output, `waiting` means that the task is waiting for you, `place` is `terminal` or `app`, and `since` is when you sent the request, in seconds since 1970.

## The account of a folder

```sh
antigravity-agent-cli project .
antigravity-agent-cli project . --json
antigravity-agent-cli use Work .
```

`project` shows which account a folder uses. With `--json` it prints `name` (of the project) and `accountId`. Both are `null` if the folder isn't a project.

`use` has the app change the account of a folder. Give the account's name or `id`. If the folder isn't a project yet, it is added first.

## Open a project

```sh
antigravity-agent-cli open .
antigravity-agent-cli open "Project name"
```

Opens the project in a terminal with its account, like **Open** in the app. Add the project and choose its account in the app first. If the app isn't running, it starts in the tray.

The command only hands the project over to the app and returns 0 once that worked. If the project can't be opened after that, the app's window says why. `use` and `open` don't work in a terminal that belongs to an account, because the user folder there is the account's own.
