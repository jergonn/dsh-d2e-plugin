import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

export const name = 'd2e-dsh'
export const inject = ['tools']

const DEFAULT_TIMEOUT_MS = 30_000
const LONG_TIMEOUT_MS = 300_000
const HEARTBEAT_INTERVAL_MS = 2_000
const HEARTBEAT_TIMEOUT_MS = 1_500
const OBJECT_OUTPUT_SCHEMA = { type: 'object', additionalProperties: true }

/** Default location of the d2e discovery file for the current platform. */
function defaultControlFile() {
  const override = process.env.D2E_CONTROL_FILE?.trim()
  if (override !== undefined && override !== '') {
    return path.resolve(override)
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA?.trim() || path.join(homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'com.threed2everything.desktop', 'd2e-automation.json')
  }
  return path.join(homedir(), '.local', 'share', 'com.threed2everything.desktop', 'd2e-automation.json')
}

function controlFileFor(config) {
  const configured = config !== null && typeof config === 'object' ? config.controlFile : undefined
  if (configured !== undefined) {
    if (typeof configured !== 'string' || configured.trim() === '') {
      throw new Error('d2e-dsh config.controlFile must be a non-empty string path.')
    }
    return path.resolve(configured.trim())
  }
  return defaultControlFile()
}

async function readDiscovery(controlFile) {
  let text
  try {
    text = await readFile(controlFile, 'utf8')
  } catch {
    throw new Error(
      `3D2Everything is not reachable: cannot read its discovery file at ${controlFile}. `
      + 'Start the 3D2Everything desktop app, or set D2E_CONTROL_FILE for a non-default app-data location.',
    )
  }

  let info
  try {
    info = JSON.parse(text)
  } catch {
    throw new Error(`3D2Everything discovery file at ${controlFile} is not valid JSON. Restart the app or update D2E_CONTROL_FILE.`)
  }

  if (info === null || typeof info !== 'object'
    || info.product !== '3D2Everything'
    || info.host !== '127.0.0.1'
    || !Number.isInteger(info.port) || info.port < 1 || info.port > 65_535
    || typeof info.token !== 'string' || info.token.length === 0) {
    throw new Error(`3D2Everything discovery file at ${controlFile} is invalid. Restart the app; the bridge only connects to 127.0.0.1.`)
  }

  return {
    origin: `http://127.0.0.1:${info.port}`,
    token: info.token,
  }
}

function requestSignal(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout])
}

async function request(config, method, apiPath, body, options = {}) {
  const controlFile = controlFileFor(config)
  const discovery = await readDiscovery(controlFile)
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const headers = { 'x-d2e-token': discovery.token }
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
  }

  let response
  let text
  try {
    response = await fetch(`${discovery.origin}${apiPath}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      // The token is a credential; never forward it through a redirect.
      redirect: 'error',
      signal: requestSignal(options.signal, timeoutMs),
    })
    text = await response.text()
  } catch (error) {
    if (options.signal?.aborted === true) {
      throw error
    }
    const reason = error?.cause?.code ?? error?.name ?? 'network error'
    const timedOut = error?.name === 'TimeoutError'
    throw new Error(
      timedOut
        ? `3D2Everything did not answer within ${Math.round(timeoutMs / 1000)} seconds at ${discovery.origin}. Check the app for a long-running geometry job.`
        : response === undefined
          ? `Cannot reach 3D2Everything at ${discovery.origin} (${reason}). Is the desktop app still running?`
          : `Lost the response from 3D2Everything at ${discovery.origin} (${reason}). Check the app and retry.`,
    )
  }

  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error(`3D2Everything returned invalid JSON (HTTP ${response.status}). Restart the app if this persists.`)
  }

  if (!response.ok || payload === null || typeof payload !== 'object' || payload.ok !== true) {
    const code = typeof payload?.error?.code === 'string' ? payload.error.code : `http_${response.status}`
    const message = typeof payload?.error?.message === 'string' ? payload.error.message : `Request failed with HTTP ${response.status}.`
    throw new Error(`3D2Everything ${code}: ${message}`)
  }
  return payload.data
}

function invalidArgument(name, message) {
  throw new Error(`invalid arguments for ${name}: ${message}`)
}

function validateValue(toolName, where, schema, value) {
  if (schema.type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      invalidArgument(toolName, `${where} must be an object`)
    }
    const properties = schema.properties ?? {}
    for (const key of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key) || value[key] === undefined) {
        invalidArgument(toolName, `${where}.${key} is required`)
      }
    }
    for (const [key, item] of Object.entries(value)) {
      if (!Object.prototype.hasOwnProperty.call(properties, key)) {
        if (schema.additionalProperties === false) {
          invalidArgument(toolName, `unknown argument ${where === 'arguments' ? key : `${where}.${key}`}`)
        }
        continue
      }
      if (item !== undefined) {
        validateValue(toolName, `${where}.${key}`, properties[key], item)
      }
    }
    return
  }

  if (schema.type === 'array') {
    if (!Array.isArray(value)) {
      invalidArgument(toolName, `${where} must be an array`)
    }
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      invalidArgument(toolName, `${where} must contain at least ${schema.minItems} items`)
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      invalidArgument(toolName, `${where} must contain at most ${schema.maxItems} items`)
    }
    if (schema.items !== undefined) {
      value.forEach((item, index) => validateValue(toolName, `${where}[${index}]`, schema.items, item))
    }
    return
  }

  if (schema.type === 'string') {
    if (typeof value !== 'string') {
      invalidArgument(toolName, `${where} must be a string`)
    }
    if (schema.minLength !== undefined && value.trim().length < schema.minLength) {
      invalidArgument(toolName, `${where} must not be blank`)
    }
    if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
      invalidArgument(toolName, `${where} must be one of ${schema.enum.map((entry) => JSON.stringify(entry)).join(', ')}`)
    }
    return
  }

  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      invalidArgument(toolName, `${where} must be a finite ${schema.type}`)
    }
    if (schema.type === 'integer' && !Number.isInteger(value)) {
      invalidArgument(toolName, `${where} must be an integer`)
    }
    if (schema.type === 'number' && Array.isArray(schema.enum) && !schema.enum.includes(value)) {
      invalidArgument(toolName, `${where} is not an allowed value`)
    }
    return
  }

  if (schema.type === 'boolean' && typeof value !== 'boolean') {
    invalidArgument(toolName, `${where} must be a boolean`)
  }
}

function tool({ name, description, properties = {}, required = [], run, readOnly = false, timeoutMs }) {
  const parameters = {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  }
  return {
    name,
    description,
    host: 'independent',
    parameters,
    output: {
      schema: OBJECT_OUTPUT_SCHEMA,
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    async execute(args, exec) {
      const value = args === undefined || args === null ? {} : args
      validateValue(name, 'arguments', parameters, value)
      return await run(value, exec)
    },
    isConcurrencySafe: () => readOnly,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }
}

const nonEmptyString = (description) => ({ type: 'string', minLength: 1, description })

const SCULTA_REFERENCE = {
  language: 'Sculta-Pipe (Z-up)',
  units: 'Recipes are in metres by default. Begin with units("mm") when your dimensions are millimetres. d2e state and assembly values are also in millimetres.',
  basicExample: 'units("mm")\nplate = rect2d(96, 58, r=8, segs=10) | extrude2d(0, 4)',
  holedPlateExample: 'units("mm")\noutline = rect2d(96, 58, r=8, segs=10)\nplate = outline\n  | cut2d(circle2d(3.2, at=(-34, 0), segs=24))\n  | cut2d(circle2d(3.2, at=(34, 0), segs=24))\n  | extrude2d(0, 4)',
  commonOperations: 'box(w, h, d, at=(x,y,z)); cyl(r, h, z0=0); circle2d(r, at=(x,y), segs=); rect2d(w, h, r=, segs=, at=(x,y)); extrude2d(z0, z1); pipe(r_outer, r_inner, height, z0=0). For solids: A | add(B) unions and A | cut(B) subtracts. For 2D outlines, cut2d(...)/union2d(...) operate before extrude2d(...). Assign named topological parts and combine with boolean pipes.',
  constraints: 'The generated result must be exactly one closed, watertight solid under strict manifold checks. Self-intersections, open shells, multiple disconnected solids and coplanar boolean problems are rejected. Split complex work into multiple parts instead of emitting a scene.',
  limits: 'Self-contained recipe only (no file imports); recipes run with --no-fs. Sculta-Pipe limits include 4,096 statements per evaluation, 200,000 faces per part, 512 items in one boolean batch and 2,048 macro calls. Keep recipes small and deterministic.',
  workflow: 'Read d2e_load_part_script to edit an existing part, or start from a reference example for a new one. A failed generation can still save the recipe, so call d2e_generate_part_geometry again with the corrected full recipe, then check d2e_state.',
}

const BINDING_DOMAIN = {
  name: 'd2e_dsh_bindings',
  version: 1,
  tables: {
    sessions: {
      valueSchema: {
        parse(value) {
          if (value === null || typeof value !== 'object' || Array.isArray(value)
            || typeof value.projectId !== 'string' || value.projectId === ''
            || typeof value.projectName !== 'string') {
            throw new Error('invalid 3D2Everything binding record')
          }
          return { projectId: value.projectId, projectName: value.projectName }
        },
      },
    },
  },
}

/**
 * Per-conversation opt-in bindings. Records exist only for conversations that
 * enabled 3D2Everything and selected a project; no record means disabled.
 * DSH's storage domain persists them; in-memory storage is only a fallback
 * for a profile without that service.
 */
function createBindingStore(ctx) {
  const memory = new Map()
  let domainPromise
  const open = () => {
    if (domainPromise !== undefined) return domainPromise
    const storageDomain = typeof ctx?.get === 'function' ? ctx.get('storageDomain') : undefined
    if (!storageDomain) {
      domainPromise = Promise.resolve(null)
    } else {
      domainPromise = storageDomain.open(BINDING_DOMAIN).catch((error) => {
        domainPromise = undefined
        throw error
      })
    }
    return domainPromise
  }
  if (typeof ctx?.effect === 'function') {
    ctx.effect(() => () => {
      if (domainPromise === undefined) return
      void domainPromise.then((domain) => domain?.close()).catch(() => {})
    })
  }
  const table = async () => {
    const domain = await open()
    return domain === null ? null : domain.table('sessions')
  }
  return {
    async get(sessionId) {
      const records = await table()
      const value = records === null ? memory.get(sessionId) : records.get(sessionId)
      return value === undefined ? null : BINDING_DOMAIN.tables.sessions.valueSchema.parse(value)
    },
    async put(sessionId, value) {
      const record = BINDING_DOMAIN.tables.sessions.valueSchema.parse(value)
      const records = await table()
      if (records === null) memory.set(sessionId, record)
      else await records.put(sessionId, record)
      return record
    },
    async delete(sessionId) {
      const records = await table()
      if (records === null) memory.delete(sessionId)
      else await records.delete(sessionId)
    },
  }
}

/** Session ids from one session through its parent chain (nearest first). */
function sessionChain(ctx, firstId, firstHeader) {
  const sessions = typeof ctx?.get === 'function' ? ctx.get('sessions') : undefined
  const ids = []
  const seen = new Set()
  let id = firstId
  let header = firstHeader
  while (typeof id === 'string' && id !== '' && !seen.has(id)) {
    seen.add(id)
    ids.push(id)
    if (!header) {
      try {
        header = sessions?.get(id)?.header
      } catch {
        header = undefined
      }
    }
    const parent = header?.parentSession
    id = typeof parent === 'string' && parent !== '' ? parent : undefined
    header = undefined
  }
  return ids
}

function sessionChainForExec(ctx, exec) {
  return sessionChain(
    ctx,
    exec?.agent?.session?.id ?? exec?.agent?.id,
    exec?.agent?.session?.header,
  )
}

function sessionChainForSession(ctx, sessionId) {
  return sessionChain(ctx, sessionId, undefined)
}

/**
 * Find the nearest enabled binding on a Session/parent chain. Subagents and
 * forks therefore inherit the binding of the conversation that started them.
 */
async function bindingForChain(bindings, chain) {
  for (const sessionId of chain) {
    const binding = await bindings.get(sessionId)
    if (binding !== null) return binding
  }
  return null
}

async function sessionInfo(ctx, config, bindings, sessionId) {
  const binding = await bindingForChain(bindings, sessionChainForSession(ctx, sessionId))
  let stateData
  try {
    stateData = await request(config, 'GET', '/v1/state', undefined, { timeoutMs: 5_000 })
  } catch (error) {
    return {
      connected: false,
      error: error instanceof Error ? error.message : String(error),
      enabled: binding !== null,
      binding,
      projects: [],
      activeProject: null,
    }
  }
  const projects = Array.isArray(stateData?.projects)
    ? stateData.projects.map((project) => ({ id: project.id, name: project.name }))
    : []
  return {
    connected: true,
    error: null,
    enabled: binding !== null,
    binding,
    bindingValid: binding === null || projects.some((project) => project.id === binding.projectId),
    projects,
    activeProject: stateData?.project
      ? { id: stateData.project.id, name: stateData.project.name }
      : null,
  }
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

function queryParamFromRequest(req, name) {
  try {
    return new URL(String(req.url ?? '/'), 'http://localhost').searchParams.get(name) ?? ''
  } catch {
    return ''
  }
}

/** Serve the composer control through authenticated same-origin Host routes. */
function registerPanelRoutes(ctx, config, bindings) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      auth: 'required',
      path: '/d2e-panel/session-info',
      handler: async (req, res, peer) => {
        if (peer?.principal?.kind !== 'owner') {
          sendJson(res, 403, { code: 'forbidden', message: 'owner access required' })
          return
        }
        if (req.method !== 'GET') {
          res.setHeader('allow', 'GET')
          sendJson(res, 405, { code: 'method_not_allowed', message: 'GET required' })
          return
        }
        const sessionId = queryParamFromRequest(req, 'sessionId')
        if (sessionId === '') {
          sendJson(res, 400, { code: 'invalid_request', message: 'sessionId is required' })
          return
        }
        try {
          sendJson(res, 200, await sessionInfo(ctx, config, bindings, sessionId))
        } catch (error) {
          sendJson(res, 500, {
            connected: false,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      },
    }))
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      auth: 'required',
      path: '/d2e-panel/bind',
      handler: async (req, res, peer) => {
        if (peer?.principal?.kind !== 'owner') {
          sendJson(res, 403, { code: 'forbidden', message: 'owner access required' })
          return
        }
        if (req.method !== 'POST') {
          res.setHeader('allow', 'POST')
          sendJson(res, 405, { code: 'method_not_allowed', message: 'POST required' })
          return
        }
        const sessionId = queryParamFromRequest(req, 'sessionId')
        const projectId = queryParamFromRequest(req, 'projectId')
        if (sessionId === '' || projectId === '') {
          sendJson(res, 400, { code: 'invalid_request', message: 'sessionId and projectId are required' })
          return
        }
        try {
          const stateData = await request(config, 'GET', '/v1/state', undefined, { timeoutMs: 5_000 })
          const project = Array.isArray(stateData?.projects)
            ? stateData.projects.find((entry) => entry?.id === projectId)
            : undefined
          if (!project) {
            sendJson(res, 409, {
              code: 'project_not_found',
              message: 'The selected 3D2Everything project no longer exists.',
            })
            return
          }
          await request(
            config,
            'POST',
            '/v1/projects/active',
            { projectId: project.id },
            { timeoutMs: DEFAULT_TIMEOUT_MS },
          )
          const binding = await bindings.put(sessionId, {
            projectId: project.id,
            projectName: project.name,
          })
          sendJson(res, 200, { ok: true, binding })
        } catch (error) {
          sendJson(res, 502, {
            code: 'd2e_unavailable',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      },
    }))
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      auth: 'required',
      path: '/d2e-panel/disable',
      handler: async (req, res, peer) => {
        if (peer?.principal?.kind !== 'owner') {
          sendJson(res, 403, { code: 'forbidden', message: 'owner access required' })
          return
        }
        if (req.method !== 'POST') {
          res.setHeader('allow', 'POST')
          sendJson(res, 405, { code: 'method_not_allowed', message: 'POST required' })
          return
        }
        const sessionId = queryParamFromRequest(req, 'sessionId')
        if (sessionId === '') {
          sendJson(res, 400, { code: 'invalid_request', message: 'sessionId is required' })
          return
        }
        try {
          await bindings.delete(sessionId)
          sendJson(res, 200, { ok: true })
        } catch (error) {
          sendJson(res, 500, {
            code: 'binding_store_failed',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      },
    }))
  })
}

/**
 * Register the 3D2Everything tools on the Host tool registry.
 * @param ctx Cordis context with the tools service.
 * @param config Optional `{ controlFile }` row configuration.
 */
export function apply(ctx, config = {}) {
  // Fail at activation rather than silently ignoring a malformed row value.
  controlFileFor(config)
  const bindings = createBindingStore(ctx)
  const bindingCache = new WeakMap()
  const requireBinding = async (exec) => {
    if (exec !== null && typeof exec === 'object' && bindingCache.has(exec)) {
      return bindingCache.get(exec)
    }
    const binding = await bindingForChain(bindings, sessionChainForExec(ctx, exec))
    if (binding === null) {
      const error = new Error(
        '3D2Everything is not enabled for this conversation. '
        + 'Open the 3D2Everything control after the mode selector to enable it and choose a project.',
      )
      error.code = 'd2e_not_enabled'
      throw error
    }
    if (exec !== null && typeof exec === 'object') bindingCache.set(exec, binding)
    return binding
  }
  const withProject = async (exec, body) => {
    const binding = await requireBinding(exec)
    return { ...body, projectId: binding.projectId }
  }
  const state = async (exec) => request(
    config,
    'POST',
    '/v1/projects/state',
    await withProject(exec, {}),
    { signal: exec.signal },
  )
  const mutation = async (apiPath, body, exec, timeoutMs = DEFAULT_TIMEOUT_MS) => request(
    config,
    'POST',
    apiPath,
    await withProject(exec, body),
    { signal: exec.signal, timeoutMs },
  )
  const clear = (value) => value.trim()

  const definitions = [
    tool({
      name: 'd2e_status',
      description: 'Check whether the running 3D2Everything desktop app is reachable through its local API. Returns the app name, version, API version, and process id. No project data is changed.',
      readOnly: true,
      run: (_args, exec) => request(config, 'GET', '/v1/health', undefined, { signal: exec.signal }),
    }),
    tool({
      name: 'd2e_state',
      description: 'Read the 3D2Everything project bound to this conversation. Enable the plugin and choose the project from the 3D2Everything control after the mode selector; every call brings d2e to that project. Returns part definitions, anchors (id, kind, local position and direction), assemblies, instances, transforms, constraints, available geometry, and project summaries. Call this before acting and after any error. Every d2e mutation returns the same authoritative state shape. Lengths are millimetres; rotations are quaternions [x, y, z, w].',
      readOnly: true,
      run: (_args, exec) => state(exec),
    }),
    tool({
      name: 'd2e_sculta_reference',
      description: 'Read a compact Sculta-Pipe language reference before authoring or repairing a part recipe. It gives units, working examples, common primitives, boolean syntax, watertightness rules and limits. Read-only; no project data is changed.',
      readOnly: true,
      run: async () => SCULTA_REFERENCE,
    }),
    tool({
      name: 'd2e_refresh',
      description: 'Rescan the 3D2Everything projects root from disk and return the bound project state. Use after project files changed outside the app, or when another tool reports stale or missing files.',
      run: (_args, exec) => mutation('/v1/refresh', {}, exec),
    }),
    tool({
      name: 'd2e_create_project',
      description: 'Create a new persisted 3D2Everything project with the given name and template, make it active, and return the new state. Fails if the name is empty, unsafe, or already exists. Use template sampleAssembly for the built-in 5-part/1-assembly example, or empty (default) for an empty project. This conversation stays bound to its current project; change the binding from the 3D2Everything control to work on the new project.',
      properties: {
        name: nonEmptyString('New project name. It also becomes the project folder name.'),
        template: {
          type: 'string',
          enum: ['empty', 'sampleAssembly'],
          description: 'empty (default) creates an empty project; sampleAssembly copies the 5-part, 1-assembly remote-control-car example.',
          default: 'empty',
        },
      },
      required: ['name'],
      run: (args, exec) => mutation('/v1/projects', {
        name: clear(args.name),
        ...(args.template === undefined ? {} : { template: args.template }),
      }, exec),
    }),
    tool({
      name: 'd2e_create_part',
      description: 'Create a new placeholder part in the bound project and return the updated state. The part starts without geometry; author a Sculta recipe with d2e_generate_part_geometry to give it real geometry. Part ids are generated by the app.',
      properties: { name: nonEmptyString('Part name, unique within the bound project.') },
      required: ['name'],
      run: (args, exec) => mutation('/v1/parts', { name: clear(args.name) }, exec),
    }),
    tool({
      name: 'd2e_create_assembly',
      description: 'Create a new empty assembly in the bound project and return the updated state. Add instances with d2e_add_assembly_instance, then position them with transforms or constraints.',
      properties: { name: nonEmptyString('Assembly name, unique within the bound project.') },
      required: ['name'],
      run: (args, exec) => mutation('/v1/assemblies', { name: clear(args.name) }, exec),
    }),
    tool({
      name: 'd2e_load_part_script',
      description: 'Read the saved Sculta recipe of a part. Returns { partId, script }; script is an empty string when the part has no recipe yet. Read-only.',
      properties: { partId: nonEmptyString('Part id from d2e_state.') },
      required: ['partId'],
      readOnly: true,
      run: (args, exec) => mutation('/v1/parts/script', { partId: clear(args.partId) }, exec),
    }),
    tool({
      name: 'd2e_generate_part_geometry',
      description: 'Save the Sculta-Pipe recipe for a part and evaluate it with the bundled Sculta engine. Call d2e_sculta_reference first unless you already know the language. Recipes are metres by default; begin with units("mm") for millimetre dimensions. On success returns the updated state with real geometry. The recipe is persisted before evaluation, so it can remain changed even when evaluation fails; on failure call d2e_state and fix the full recipe before retrying. Only a single closed, watertight solid is accepted.',
      properties: {
        partId: nonEmptyString('Part id from d2e_state.'),
        script: nonEmptyString('Complete Sculta-Pipe model recipe source code. Start with units("mm") for millimetre dimensions; one closed watertight solid; self-contained (no file imports).'),
      },
      required: ['partId', 'script'],
      timeoutMs: LONG_TIMEOUT_MS,
      run: (args, exec) => mutation(
        '/v1/parts/geometry/generate',
        { partId: clear(args.partId), script: args.script },
        exec,
        LONG_TIMEOUT_MS,
      ),
    }),
    tool({
      name: 'd2e_export_part_geometry',
      description: 'Export the saved Sculta recipe of a part as STL or 3MF into the bound project exports folder. Returns { format, path, relativePath, bytes }; path is absolute and relativePath is project-relative. Read d2e_state or verify the file after export.',
      properties: {
        partId: nonEmptyString('Part id from d2e_state.'),
        format: { type: 'string', enum: ['stl', '3mf'], description: 'Export container format.' },
      },
      required: ['partId', 'format'],
      timeoutMs: LONG_TIMEOUT_MS,
      run: (args, exec) => mutation(
        '/v1/parts/geometry/export',
        { partId: clear(args.partId), format: args.format },
        exec,
        LONG_TIMEOUT_MS,
      ),
    }),
    tool({
      name: 'd2e_add_assembly_instance',
      description: 'Place a new instance of an existing part into an assembly and return the updated state. The app generates the instance id and chooses a row offset so unconstrained instances do not overlap at the origin; the first instance is fixed. Use anchor ids and transforms from the returned state.',
      properties: {
        assemblyId: nonEmptyString('Assembly id from d2e_state.'),
        partId: nonEmptyString('Part id to instantiate.'),
      },
      required: ['assemblyId', 'partId'],
      run: (args, exec) => mutation('/v1/assemblies/instances', {
        assemblyId: clear(args.assemblyId),
        partId: clear(args.partId),
      }, exec),
    }),
    tool({
      name: 'd2e_remove_assembly_instance',
      description: 'Remove an instance and every constraint that references it from an assembly, then return the updated state. This is destructive to that instance; confirm its id from d2e_state first.',
      properties: {
        assemblyId: nonEmptyString('Assembly id from d2e_state.'),
        instanceId: nonEmptyString('Instance id from the same assembly.'),
      },
      required: ['assemblyId', 'instanceId'],
      run: (args, exec) => mutation('/v1/assemblies/instances/remove', {
        assemblyId: clear(args.assemblyId),
        instanceId: clear(args.instanceId),
      }, exec),
    }),
    tool({
      name: 'd2e_set_instance_transform',
      description: 'Set an assembly instance rigid transform and re-solve constraints. translation is [x, y, z] in millimetres; rotation is a normalized quaternion [x, y, z, w]. Non-fixed instances driven by constraints may be repositioned by the solver. Fixed instances remain solver roots and keep their stored transform; conflicting constraints are rejected without saving. Returns updated state.',
      properties: {
        assemblyId: nonEmptyString('Assembly id from d2e_state.'),
        instanceId: nonEmptyString('Instance id from the same assembly.'),
        translation: {
          type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3,
          description: 'Translation [x, y, z] in millimetres.',
        },
        rotation: {
          type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4,
          description: 'Rotation quaternion [x, y, z, w].',
        },
      },
      required: ['assemblyId', 'instanceId', 'translation', 'rotation'],
      run: (args, exec) => mutation('/v1/assemblies/instances/transform', {
        assemblyId: clear(args.assemblyId),
        instanceId: clear(args.instanceId),
        translation: args.translation,
        rotation: args.rotation,
      }, exec),
    }),
    tool({
      name: 'd2e_set_instance_fixed',
      description: 'Mark an assembly instance as fixed (a solver root) or solvable, re-solve, and return the updated state. Fixed instances keep their stored transform exactly. Constraints that conflict with fixed roots are rejected without saving rather than moving the roots.',
      properties: {
        assemblyId: nonEmptyString('Assembly id from d2e_state.'),
        instanceId: nonEmptyString('Instance id from the same assembly.'),
        fixed: { type: 'boolean', description: 'true makes the instance a fixed solver root; false makes it solvable.' },
      },
      required: ['assemblyId', 'instanceId', 'fixed'],
      run: (args, exec) => mutation('/v1/assemblies/instances/fixed', {
        assemblyId: clear(args.assemblyId),
        instanceId: clear(args.instanceId),
        fixed: args.fixed,
      }, exec),
    }),
    tool({
      name: 'd2e_add_assembly_constraint',
      description: 'Add an anchor-based constraint between two assembly instances, solve, and return the updated state. kind faceCoincident requires two face anchors and mates them with the child face pointing opposite the parent face; kind coaxial requires two axis anchors and aligns them in the same direction. offset is signed millimetres along the parent (a) anchor world direction and defaults to 0. The child (b) is positioned relative to parent (a). Conflicts or invalid anchor ids/kinds are rejected without saving.',
      properties: {
        assemblyId: nonEmptyString('Assembly id from d2e_state.'),
        kind: { type: 'string', enum: ['faceCoincident', 'coaxial'], description: 'faceCoincident requires two face anchors (child face opposite parent); coaxial requires two axis anchors (same direction).' },
        aInstanceId: nonEmptyString('Parent instance id.'),
        aAnchorId: nonEmptyString('Anchor id on the parent instance part.'),
        bInstanceId: nonEmptyString('Child instance id.'),
        bAnchorId: nonEmptyString('Anchor id on the child instance part.'),
        offset: { type: 'number', description: 'Offset in millimetres along the parent anchor direction; defaults to 0.', default: 0 },
      },
      required: ['assemblyId', 'kind', 'aInstanceId', 'aAnchorId', 'bInstanceId', 'bAnchorId'],
      run: (args, exec) => mutation('/v1/assemblies/constraints', {
        assemblyId: clear(args.assemblyId),
        kind: args.kind,
        aInstanceId: clear(args.aInstanceId),
        aAnchorId: clear(args.aAnchorId),
        bInstanceId: clear(args.bInstanceId),
        bAnchorId: clear(args.bAnchorId),
        offset: args.offset ?? 0,
      }, exec),
    }),
    tool({
      name: 'd2e_remove_assembly_constraint',
      description: 'Remove a constraint from an assembly and return the updated state. Instance transforms stay where the solver last placed them; remove only the constraint id echoed by d2e_state.',
      properties: {
        assemblyId: nonEmptyString('Assembly id from d2e_state.'),
        constraintId: nonEmptyString('Constraint id from the same assembly.'),
      },
      required: ['assemblyId', 'constraintId'],
      run: (args, exec) => mutation('/v1/assemblies/constraints/remove', {
        assemblyId: clear(args.assemblyId),
        constraintId: clear(args.constraintId),
      }, exec),
    }),
  ]

  for (const definition of definitions) {
    const gated = {
      ...definition,
      async execute(args, exec) {
        await requireBinding(exec)
        return await definition.execute(args, exec)
      },
    }
    ctx.effect(() => ctx.tools.register(gated))
  }

  if (typeof ctx.inject === 'function') {
    registerPanelRoutes(ctx, config, bindings)
  }

  // A small heartbeat makes the desktop app's "DSH connected" indicator real:
  // d2e considers the plugin connected only while these authenticated pings
  // keep arriving. Model requests and conversation state never leave DSH
  // through this path.
  ctx.effect(() => {
    let stopped = false
    let timer
    const beat = async () => {
      if (stopped) return
      try {
        await request(config, 'POST', '/v1/presence', {}, { timeoutMs: HEARTBEAT_TIMEOUT_MS })
      } catch {
        // d2e may not be running yet, or may be shutting down. Keep polling;
        // the d2e TTL expires on its own while no heartbeats arrive.
      }
      if (!stopped) {
        timer = setTimeout(() => { void beat() }, HEARTBEAT_INTERVAL_MS)
        timer.unref?.()
      }
    }
    void beat()
    return () => {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
    }
  })
}
