# Remote layouts and extensions API

The web app can load layouts and extensions from a server, so that everyone who opens it gets the same ones, and can share layouts with **Share with team…**. Lichtblick includes the client for this but not a server. This page describes the HTTP API a server has to provide.

## Turn it on

Both of these are needed:

1. Build the web app with `API_URL` set to the base URL of your server. Webpack writes it into the bundle, so setting it when the app runs has no effect.

   ```sh
   API_URL=/api yarn run web:build:prod
   ```

2. Open the app with a `workspace` query parameter, for example `https://lichtblick.example.com/?workspace=my-team`. It is sent to the server in the request path.

Without either one, the app keeps layouts and extensions in the browser only.

## Requests and replies

- Paths below are relative to `API_URL`.
- Requests carry the header `Api-Version: 1.0`. Bodies are JSON, except for the extension upload.
- Reply with `Content-Type: application/json` and wrap the content in `data`:

  ```json
  { "data": [], "timestamp": "2026-01-01T00:00:00.000Z", "path": "workspaces/my-team/layouts" }
  ```

  Only `data` is required.
- Any status outside 200–299 is shown to the user as an error.

> [!WARNING]
> The client sends no user name or token. It only includes cookies when the server is on the same origin. If the server accepts changes, control who can reach it, for example with a login at a reverse proxy.

## Layouts

| Method and path | Request body | `data` in the reply |
| --- | --- | --- |
| `GET workspaces/{workspace}/layouts` | | Array of layouts |
| `POST workspaces/{workspace}/layout` | `layoutId`, `name`, `data`, `permission` | `{ "layout": <layout> }` |
| `PUT layouts/{id}` | Any of `name`, `data`, `permission` | The updated layout |
| `DELETE workspaces/{workspace}/layout/{id}` | | Any value |

A layout looks like this:

```json
{
  "id": "server-id",
  "layoutId": "2f1c8a52-0c0e-4c53-9c0f-6f5f7a1f0b11",
  "name": "My layout",
  "data": { "configById": {}, "globalVariables": {}, "userNodes": {} },
  "workspace": "my-team",
  "permission": "ORG_WRITE",
  "from": "",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

- **`id`** is set by the server and used in the paths. **`layoutId`** is set by the client: store it and return it unchanged.
- **`updatedAt`** must change on every save. Clients compare it with the value they hold to decide whether to load the layout again, and ignore updates to a layout that has none.
- **`permission`** is `ORG_WRITE` for layouts shared from the app. The app also accepts `ORG_READ`, but still offers rename, save and delete for those layouts, so a server that has read-only layouts must refuse the change itself, for example with a 403.
- `PUT` does not say which version the user edited, so the last save wins.

### Favorite layouts

| Method and path | `data` in the reply |
| --- | --- |
| `GET profile/favorite-layouts` | `{ "favoriteLayouts": ["server-id"] }` |
| `PUT profile/favorite-layouts/{id}` | Ignored |
| `DELETE profile/favorite-layouts/{id}` | Ignored |

These are per user, so they need a server that can tell users apart. A server that can't should return an empty list.

## Extensions

| Method and path | Request body | Reply |
| --- | --- | --- |
| `GET workspaces/{workspace}/extensions` | | `data`: array of extensions |
| `GET extensions/{id}` | | `data`: the extension |
| `GET extensions/{id}/download` | | The `.foxe` file itself, not wrapped in `data` |
| `POST workspaces/{workspace}/extension` | Multipart form: `file`, plus the fields below | `data`: `{ "extension": <extension> }` |
| `DELETE workspaces/{workspace}/extension/{id}` | | Ignored; 404 if it doesn't exist |

An extension has `id`, `extensionId`, `fileId`, `scope` (`org`), `name`, `displayName`, `qualifiedName`, `publisher`, `version`, `description`, `keywords`, `license`, `homepage`, `readme` and `changelog`.

An extension is code that runs in the browser of everyone who opens the workspace, so restrict who can upload one.

## Read-only server

To give everyone the same layouts and extensions without letting them change anything, a static file server is enough. Serve JSON files for the two list requests and `profile/favorite-layouts`, and the `.foxe` files for the downloads.

## Source

The client is in `packages/suite-base/src`: `api/layouts`, `api/extensions` and `services/http/HttpService.ts`.
