import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp, readFile, readdir, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {unstable_dev} from "wrangler";
import {sample} from "../lib/show.js";

const config = "dist/server/wrangler.json";
const migrationDir = "dist/.openai/drizzle";
const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const manifest = await readJson(".openai/hosting.json");
assert.deepEqual(await readJson("dist/.openai/hosting.json"), manifest, "Packaged hosting manifest differs from source");
assert.equal(manifest.d1, "DB", "The project API requires the DB binding");
if (process.env.EXPECTED_SITES_PROJECT_ID) {
  assert.equal(manifest.project_id, process.env.EXPECTED_SITES_PROJECT_ID, "Unexpected Sites project ID");
}
const wrangler = await readJson(config);
assert.equal(wrangler.main, "index.js", "Expected the built Sites worker at dist/server/index.js");
assert.ok(wrangler.d1_databases?.some(db => db.binding === "DB"), "Built worker lacks the DB binding");
const journal = await readJson(`${migrationDir}/meta/_journal.json`);
assert.deepEqual(journal, await readJson("drizzle/meta/_journal.json"), "Packaged migration journal differs from source");
const migrations = journal.entries.map(entry => entry.tag + ".sql");
const sqlFiles = async dir => (await readdir(dir)).filter(name => name.endsWith(".sql")).sort();
assert.deepEqual(await sqlFiles("drizzle"), [...migrations].sort(), "Source migrations and journal disagree");
assert.deepEqual(await sqlFiles(migrationDir), [...migrations].sort(), "Packaged migrations and journal disagree");
assert.equal(migrations[0], "0000_clear_flatman.sql", "Expected the original deployed database migration");

const state = await mkdtemp(join(tmpdir(), "lampey-sites-check-"));
const legacy = {version: 1, name: "Existing show", fixtures: [], devices: [], networks: []};
const legacyId = "existing-show";
function executeD1(...args) {
  execFileSync(process.execPath, ["./node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB",
    "--local", "--config", config, "--persist-to", state, ...args], {stdio: "inherit", windowsHide: true});
}

const sha256 = text => createHash("sha256").update(text).digest("hex");
const ownerEmail = "owner@example.test", sessionToken = "lls_verify-session";

let worker;
try {
  for (const [i, name] of migrations.entries()) {
    const path = join(migrationDir, name);
    assert.deepEqual(await readFile(path), await readFile(join("drizzle", name)), "Packaged SQL differs: " + name);
    executeD1("--file", path);
    if (i === 0) {
      // Seed the original schema before later migrations run, as on an existing Site.
      executeD1("--command", `INSERT INTO designs (id,name,body,revision,updated) VALUES ('${legacyId}','Existing show','${JSON.stringify(legacy)}',7,1)`);
    }
  }
  // An owner and a browser session, seeded the way the first owner is seeded on the Site.
  executeD1("--command", `INSERT INTO members (email,role,created) VALUES ('${ownerEmail}','owner',1); INSERT INTO sessions (token_hash,email,name,created,expires) VALUES ('${sha256(sessionToken)}','${ownerEmail}','Owner',1,${Date.now() + 86400000})`);
  worker = await unstable_dev("dist/server/index.js", {
    config, local: true, ip: "127.0.0.1", port: 0, inspectorPort: 0, persistTo: state,
    experimental: {watch: false, disableExperimentalWarning: true, disableDevRegistry: true}
  });
  // Requests act as the seeded owner unless marked `anonymous`, since sign-in is configured.
  async function request(path, init, expected = 200) {
    const {anonymous, ...rest} = init || {};
    const headers = {...(anonymous || rest.headers?.Authorization ? {} : {Cookie: "ll_session=" + sessionToken}), ...rest.headers};
    const response = await worker.fetch(path, {...rest, headers, signal: AbortSignal.timeout(15000)});
    if (response.status !== expected) assert.fail(`${init?.method || "GET"} ${path} returned ${response.status}: ${(await response.text()).slice(0, 400)}`);
    return response;
  }
  const html = await (await request("/")).text();
  const script = html.match(/<script\b[^>]*\bsrc="(\/_next\/[^"]+\.js)(?:\?[^"]*)?"/)?.[1];
  assert.ok(script, "Planner HTML lacks a client entry script");
  const javascript = await request(script);
  assert.match(javascript.headers.get("Content-Type") || "", /javascript/);
  assert.ok((await javascript.arrayBuffer()).byteLength > 0, "Empty client script");
  const model = Buffer.from(await (await request("/property.glb")).arrayBuffer());
  assert.equal(model.toString("ascii", 0, 4), "glTF", "The model URL did not serve a GLB");
  assert.deepEqual(model, await readFile("public/property.glb"), "Served model differs from source");

  assert.match(await (await request("/llms.txt")).text(), /^# Lampey Lights Studio/, "llms.txt is not served");
  const read = async id => (await request("/api/projects?id=" + id)).json();
  const save = async (id, revision, design, expected = 200) => (await request("/api/projects", {
    method: "PUT", headers: {"Content-Type": "application/json"}, body: JSON.stringify({id, revision, design})
  }, expected)).json();
  const old = await read(legacyId);
  assert.equal(old.revision, 7);
  assert.equal(old.design.name, legacy.name);
  const edit = {...old.design, name: "Updated existing show"};
  assert.equal((await save(legacyId, old.revision, edit)).revision, 8);
  await save(legacyId, old.revision, legacy, 409);
  assert.equal((await read(legacyId)).design.name, edit.name);
  const design = sample();
  assert.equal((await save("new-show", 0, design)).revision, 1);
  const saved = await read("new-show");
  assert.deepEqual(saved.design.fixtures.map(f => f.id), design.fixtures.map(f => f.id));
  const projects = await (await request("/api/projects")).json();
  assert.ok(projects.some(row => row.id === legacyId) && projects.some(row => row.id === "new-show"));

  // Shared Light-O-Rama show: upload a file in parts, publish, read back, reject a stale edit, clear.
  const showApi = "/api/shows";
  const bytes = Buffer.from("Light-O-Rama sequence ".repeat(4000));
  const hash = createHash("sha256").update(bytes).digest("hex");
  const half = Math.ceil(bytes.length / 2);
  const manifest = {name: "Winter", sequences: [{fileName: "A.loredit", enc: "json", hash, parts: 2, size: bytes.length}], audio: []};
  const publish = (body, expected) => request(showApi + "?project=new-show", {method: "PUT", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)}, expected);
  assert.equal((await (await request(showApi + "?project=new-show")).json()).version, 0);
  await request(`${showApi}?blob=${hash}&part=0&parts=2`, {method: "PUT", body: bytes.subarray(0, half).toString("base64")});
  await publish({manifest, showId: "show-1", baseVersion: 0}, 409);
  await request(`${showApi}?blob=${hash}&part=1&parts=2`, {method: "PUT", body: bytes.subarray(half).toString("base64")});
  const have = (await (await request(showApi, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({hashes: [hash]})})).json()).have;
  assert.deepEqual(have[hash].sort(), [0, 1]);
  assert.equal((await (await publish({manifest, showId: "show-1", baseVersion: 0})).json()).version, 1);
  const sharedShow = await (await request(showApi + "?project=new-show")).json();
  assert.equal(sharedShow.version, 1);
  assert.deepEqual(sharedShow.manifest.sequences, manifest.sequences);
  const parts = await Promise.all([0, 1].map(async part => Buffer.from(await (await request(`${showApi}?blob=${hash}&part=${part}`)).text(), "base64")));
  assert.deepEqual(Buffer.concat(parts), bytes, "Shared show file did not round-trip");
  await publish({manifest: {...manifest, name: "Stale"}, showId: "show-1", baseVersion: 0}, 409);
  assert.equal((await (await publish({manifest: {...manifest, name: "Spring"}, showId: "show-2", baseVersion: 0, force: true})).json()).version, 2);
  assert.equal((await (await request(showApi + "?project=new-show&head=1")).json()).name, "Spring");
  await request(showApi + "?project=new-show", {method: "DELETE"});
  const cleared = await (await request(showApi + "?project=new-show")).json();
  assert.ok(cleared.cleared && cleared.manifest === null && cleared.version === 3);

  // Roles, personal access tokens and the MCP endpoint.
  const asOwner = {Cookie: "ll_session=" + sessionToken};
  const jsonBody = (method, body, headers = {}) => ({method, headers: {"Content-Type": "application/json", ...headers}, body: JSON.stringify(body)});
  const anon = await (await request("/api/auth", {anonymous: true})).json();
  assert.equal(anon.user, null);
  assert.equal(anon.role, anon.authEnabled ? "viewer" : "editor", "Signed-out visitors view once sign-in is configured");
  if (anon.authEnabled) {
    assert.match(anon.googleClientId, /\.apps\.googleusercontent\.com$/);
    await request("/api/projects?id=new-show", {anonymous: true});
    await request("/api/projects", {anonymous: true, ...jsonBody("PUT", {id: "new-show", revision: 0, design: sample()})}, 401);
    await request("/api/shows?project=new-show", {anonymous: true, method: "DELETE"}, 401);
  }
  const me = await (await request("/api/auth", {headers: asOwner})).json();
  assert.equal(me.user.email, ownerEmail);
  assert.equal(me.role, "owner");
  await request("/api/members", {anonymous: true}, 401);
  await request("/api/members", jsonBody("PUT", {email: "Editor@Example.test", role: "editor"}, asOwner));
  assert.ok((await (await request("/api/members", {headers: asOwner})).json()).members.some(m => m.email === "editor@example.test" && m.role === "editor"));
  await request("/api/members?email=" + ownerEmail, {method: "DELETE", headers: asOwner}, 403);
  // A cross-site request can't ride the session cookie.
  await request("/api/tokens", jsonBody("POST", {name: "Evil", role: "owner"}, {...asOwner, Origin: "https://evil.example"}), 403);
  const editorToken = (await (await request("/api/tokens", jsonBody("POST", {name: "Claude", role: "editor", days: 30}, asOwner))).json()).token;
  const viewerToken = (await (await request("/api/tokens", jsonBody("POST", {name: "Reader", role: "viewer"}, asOwner))).json()).token;
  assert.match(editorToken, /^llt_/);
  const mcp = (token, message, expected = 200) => request("/api/mcp", jsonBody("POST", message, token ? {Authorization: "Bearer " + token} : {}), expected);
  await mcp(null, {jsonrpc: "2.0", id: 1, method: "ping"}, 401);
  await mcp("llt_wrong", {jsonrpc: "2.0", id: 1, method: "ping"}, 401);
  const init = await (await mcp(editorToken, {jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {name: "verify", version: "1"}}})).json();
  assert.equal(init.result.serverInfo.name, "lampey-lights");
  await mcp(editorToken, {jsonrpc: "2.0", method: "notifications/initialized"}, 202);
  const before = (await (await request("/api/projects?id=new-show&head=1")).json()).revision;
  const add = await (await mcp(editorToken, {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "add_strand", arguments: {design_id: "new-show", mount: "porch.rail.left", name: "MCP strand"}}})).json();
  assert.equal(add.result.isError, false, add.result.content?.[0]?.text);
  assert.equal((await (await request("/api/projects?id=new-show&head=1")).json()).revision, before + 1);
  assert.ok((await read("new-show")).design.fixtures.some(f => f.name === "MCP strand"), "MCP edit was not saved");
  const viewerAdd = await (await mcp(viewerToken, {jsonrpc: "2.0", id: 3, method: "tools/call", params: {name: "add_strand", arguments: {design_id: "new-show", mount: "porch.rail.left"}}})).json();
  assert.equal(viewerAdd.result.isError, true);
  const tokens = (await (await request("/api/tokens", {headers: asOwner})).json()).tokens;
  await request("/api/tokens?id=" + tokens.find(t => t.name === "Claude").id, {method: "DELETE", headers: asOwner});
  await mcp(editorToken, {jsonrpc: "2.0", id: 4, method: "ping"}, 401);
  await request("/api/auth", {method: "DELETE", headers: asOwner});
  assert.equal((await (await request("/api/auth", {headers: asOwner})).json()).user, null, "Signing out ends the session");
  console.log("Sites worker served the planner, client script and model, upgraded a legacy design, saved a new show, shared a Light-O-Rama show, and enforced roles, access tokens and MCP.");
} finally {
  try { await worker?.stop(); }
  finally { await rm(state, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}); }
}
