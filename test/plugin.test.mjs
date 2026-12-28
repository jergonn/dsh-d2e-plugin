import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import http from 'node:http'
import vm from 'node:vm'
import { apply } from '../index.js'

const TOKEN = 'test-token-0123456789abcdef'
const STATE = {
  activeProjectId: 'demo',
  project: { id: 'demo', name: 'Demo', parts: [], assemblies: [] },
  projects: [{ id: 'demo', name: 'Demo' }],
  geometries: [],
  projectsRoot: 'C:/demo',
}
const STATE_TWO = {
  ...STATE,
  projects: [{ id: 'demo', name: 'Demo' }, { id: 'other', name: 'Other' }],
}

function testExec(sessionId = 'test-session', extra = {}) {
  return {
    signal: new AbortController().signal,
    agent: { session: { id: sessionId, ...extra } },
  }
}

async function fixture(handler, options = {}) {
  const requests = []
  let presenceBeats = 0
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (req.method === 'POST' && req.url === '/v1/presence') {
        presenceBeats += 1
        res.writeHead(200, { 'content-type': 'application/json', connection: 'close' })
        res.end(JSON.stringify({ ok: true, data: { connected: true } }))
        return
      }
      const body = raw === '' ? undefined : JSON.parse(raw)
      requests.push({ method: req.method, url: req.url, token: req.headers['x-d2e-token'], body })
      const result = handler(req, body, stateData)
      const status = result.status ?? 200
      res.writeHead(status, {
        'content-type': 'application/json',
        connection: 'close',
        ...(result.headers ?? {}),
      })
      res.end(result.raw ?? JSON.stringify(result.payload))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const dir = await mkdtemp(path.join(tmpdir(), 'd2e-dsh-test-'))
  const controlFile = options.controlFileMissing === true
    ? path.join(dir, 'missing-automation.json')
    : path.join(dir, 'd2e-automation.json')
  if (options.controlFileMissing !== true) {
    await writeFile(controlFile, JSON.stringify({
      product: '3D2Everything', version: 1, host: '127.0.0.1', port, token: TOKEN, pid: 1,
    }))
  }

  const stateData = options.state ?? STATE
  const bindings = new Map(Object.entries(options.bindings ?? {
    'test-session': { projectId: 'demo', projectName: 'Demo' },
  }))
  const storageDomain = {
    async open(spec) {
      assert.equal(spec.name, 'd2e_dsh_bindings')
      return {
        table(name) {
          assert.equal(name, 'sessions')
          return {
            get: (key) => bindings.get(key),
            put: async (key, value) => { bindings.set(key, value) },
            delete: async (key) => { bindings.delete(key) },
          }
        },
        async close() {},
      }
    },
  }

  const tools = new Map()
  const disposers = []
  const panelRoutes = new Map()
  const ctx = {
    effect(factory) {
      const dispose = factory()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => tools.delete(definition.name)
      },
    },
    get(service) {
      if (service === 'storageDomain') return storageDomain
      if (service === 'sessions') return options.sessionsService
      return undefined
    },
    ...(options.panelRoutes === true ? {
      inject(_deps, callback) {
        callback({
          effect(factory) {
            const dispose = factory()
            if (typeof dispose === 'function') disposers.push(dispose)
            return dispose
          },
          webServer: {
            register(route) {
              panelRoutes.set(route.path, route)
              return () => panelRoutes.delete(route.path)
            },
          },
        })
      },
    } : {}),
  }
  apply(ctx, { controlFile })
  return {
    tools,
    requests,
    bindings,
    stateData,
    panelRoutes,
    presenceBeats: () => presenceBeats,
    cleanup: async () => {
      for (const dispose of disposers.splice(0)) dispose()
      await new Promise((resolve) => server.close(resolve))
      await rm(dir, { recursive: true, force: true })
    },
  }
}

const ok = (data) => ({ payload: { ok: true, data } })

function responseRecorder() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    end(body) { this.body = String(body ?? '') },
  }
}

async function callRoute(route, method, url, ownerKind = 'owner') {
  const res = responseRecorder()
  await route.handler(
    { method, url },
    res,
    { principal: { kind: ownerKind } },
  )
  return { res, payload: JSON.parse(res.body) }
}

test('registers the full opt-in d2e tool set with valid object schemas', async () => {
  const f = await fixture(() => ok(STATE))
  try {
    const names = [...f.tools.keys()]
    assert.equal(names.length, 16)
    for (const name of names) {
      assert.match(name, /^d2e_[a-z_]+$/)
      const definition = f.tools.get(name)
      assert.equal(definition.parameters.type, 'object')
      assert.equal(definition.output.schema.type, 'object')
      assert.equal(definition.host, 'independent')
      assert.equal(typeof definition.execute, 'function')
      assert.match(definition.description, /3D2Everything|assembly|Sculta|part|project/i)
    }
    assert.equal(f.tools.has('d2e_switch_project'), false)
    for (const expected of [
      'd2e_status', 'd2e_state', 'd2e_refresh', 'd2e_create_project',
      'd2e_sculta_reference', 'd2e_create_part', 'd2e_create_assembly', 'd2e_add_assembly_instance',
      'd2e_remove_assembly_instance', 'd2e_set_instance_transform', 'd2e_set_instance_fixed',
      'd2e_add_assembly_constraint', 'd2e_remove_assembly_constraint', 'd2e_load_part_script',
      'd2e_generate_part_geometry', 'd2e_export_part_geometry',
    ]) {
      assert.ok(f.tools.has(expected), expected)
    }
  } finally {
    await f.cleanup()
  }
})

test('state and mutations send the conversation binding projectId explicitly', async () => {
  const f = await fixture(() => ok(STATE))
  try {
    const state = await f.tools.get('d2e_state').execute({}, testExec())
    assert.deepEqual(state, STATE)
    assert.equal(f.requests[0].method, 'POST')
    assert.equal(f.requests[0].url, '/v1/projects/state')
    assert.equal(f.requests[0].token, TOKEN)
    assert.deepEqual(f.requests[0].body, { projectId: 'demo' })

    await f.tools.get('d2e_create_part').execute({ name: 'Scoped Part' }, testExec())
    assert.equal(f.requests[1].url, '/v1/parts')
    assert.deepEqual(f.requests[1].body, { name: 'Scoped Part', projectId: 'demo' })
  } finally {
    await f.cleanup()
  }
})

test('a conversation is disabled until the composer control binds a project', async () => {
  const f = await fixture(() => ok(STATE), { bindings: {} })
  try {
    for (const name of ['d2e_status', 'd2e_state', 'd2e_sculta_reference', 'd2e_create_part']) {
      await assert.rejects(
        f.tools.get(name).execute(name === 'd2e_create_part' ? { name: 'Must Not Leak' } : {}, testExec('disabled-session')),
        /not enabled for this conversation.*3D2Everything control after the mode selector/,
        name,
      )
    }
    assert.equal(f.requests.length, 0)
  } finally {
    await f.cleanup()
  }
})

test('subagent sessions inherit the parent conversation binding', async () => {
  const f = await fixture(() => ok(STATE), {
    bindings: { root: { projectId: 'demo', projectName: 'Demo' } },
  })
  try {
    await f.tools.get('d2e_create_part').execute(
      { name: 'Child Scoped Part' },
      testExec('child-1', { header: { parentSession: 'root' } }),
    )
    assert.equal(f.requests.length, 1)
    assert.equal(f.requests[0].url, '/v1/parts')
    assert.equal(f.requests[0].body.projectId, 'demo')
  } finally {
    await f.cleanup()
  }
})

test('create-project forwards its template but keeps the bound projectId', async () => {
  const f = await fixture(() => ok(STATE))
  try {
    await f.tools.get('d2e_create_project').execute(
      { name: 'Sample', template: 'sampleAssembly' },
      testExec(),
    )
    assert.deepEqual(f.requests[0].body, {
      name: 'Sample',
      template: 'sampleAssembly',
      projectId: 'demo',
    })
  } finally {
    await f.cleanup()
  }
})

test('constraint tool posts camelCase arguments and defaults offset to zero', async () => {
  const f = await fixture(() => ok(STATE))
  try {
    const result = await f.tools.get('d2e_add_assembly_constraint').execute({
      assemblyId: 'assembly-1',
      kind: 'faceCoincident',
      aInstanceId: 'instance-1',
      aAnchorId: 'top',
      bInstanceId: 'instance-2',
      bAnchorId: 'bottom',
    }, testExec())
    assert.deepEqual(result, STATE)
    assert.deepEqual(f.requests[0].body, {
      assemblyId: 'assembly-1',
      kind: 'faceCoincident',
      aInstanceId: 'instance-1',
      aAnchorId: 'top',
      bInstanceId: 'instance-2',
      bAnchorId: 'bottom',
      offset: 0,
      projectId: 'demo',
    })
  } finally {
    await f.cleanup()
  }
})

test('geometry and export tools keep their long-operation timeout budget', async () => {
  const f = await fixture((req, body) => {
    if (req.url === '/v1/parts/geometry/generate') return ok(STATE)
    if (req.url === '/v1/parts/geometry/export') {
      return ok({ format: 'stl', path: 'C:/demo/exports/part.stl', relativePath: 'exports/part.stl', bytes: 12 })
    }
    throw new Error(`unexpected ${req.url}`)
  })
  try {
    const generate = f.tools.get('d2e_generate_part_geometry')
    const exported = f.tools.get('d2e_export_part_geometry')
    assert.equal(generate.timeoutMs, 300_000)
    assert.equal(exported.timeoutMs, 300_000)
    await generate.execute({ partId: 'part-1', script: 'units("mm")\ncube = box(10, 10, 10)' }, testExec())
    await exported.execute({ partId: 'part-1', format: 'stl' }, testExec())
    assert.deepEqual(f.requests.map((entry) => entry.body), [
      { partId: 'part-1', script: 'units("mm")\ncube = box(10, 10, 10)', projectId: 'demo' },
      { partId: 'part-1', format: 'stl', projectId: 'demo' },
    ])
  } finally {
    await f.cleanup()
  }
})

test('a domain error from d2e is surfaced with its code and message', async () => {
  const f = await fixture(() => ({
    status: 400,
    payload: { ok: false, error: { code: 'anchor_not_found', message: 'Anchor top does not exist.' } },
  }))
  try {
    await assert.rejects(
      f.tools.get('d2e_state').execute({}, testExec()),
      /3D2Everything anchor_not_found: Anchor top does not exist\./,
    )
  } finally {
    await f.cleanup()
  }
})

test('missing discovery file gives an actionable error only after the conversation is enabled', async () => {
  const f = await fixture(() => ok(STATE), { controlFileMissing: true })
  try {
    await assert.rejects(
      f.tools.get('d2e_state').execute({}, testExec()),
      /Start the 3D2Everything desktop app/,
    )
  } finally {
    await f.cleanup()
  }
})

test('Sculta reference tool works when enabled and exposes millimetre guidance', async () => {
  const f = await fixture(() => { throw new Error('reference must not hit HTTP') })
  try {
    const reference = f.tools.get('d2e_sculta_reference')
    assert.equal(reference.isConcurrencySafe(), true)
    const value = await reference.execute({}, testExec())
    assert.match(value.units, /metres by default/)
    assert.match(value.units, /units\("mm"\)/)
    assert.match(value.holedPlateExample, /^units\("mm"\)/)
    assert.match(value.constraints, /watertight/)
    assert.match(value.limits, /4,096 statements/)
  } finally {
    await f.cleanup()
  }
})

test('model arguments are validated before any request is sent', async () => {
  const f = await fixture(() => ok(STATE))
  try {
    const exec = testExec()
    await assert.rejects(
      f.tools.get('d2e_create_part').execute({ name: 123 }, exec),
      /invalid arguments for d2e_create_part: arguments\.name must be a string/,
    )
    await assert.rejects(
      f.tools.get('d2e_create_part').execute({ name: '   ' }, exec),
      /must not be blank/,
    )
    await assert.rejects(
      f.tools.get('d2e_state').execute({ unexpected: true }, exec),
      /unknown argument unexpected/,
    )
    await assert.rejects(
      f.tools.get('d2e_set_instance_transform').execute({
        assemblyId: 'a', instanceId: 'i', translation: [0, 0], rotation: [0, 0, 0, 1],
      }, exec),
      /must contain at least 3 items/,
    )
    await assert.rejects(
      f.tools.get('d2e_export_part_geometry').execute(
        { partId: 'part-1', format: 'step' }, exec,
      ),
      /must be one of "stl", "3mf"/,
    )
    assert.equal(f.requests.length, 0)
  } finally {
    await f.cleanup()
  }
})

test('redirects are rejected so the bearer token is never forwarded', async () => {
  const f = await fixture((req) => ({
    status: 302,
    headers: { location: `http://${req.headers.host}/v1/redirected` },
    payload: {},
  }))
  try {
    await assert.rejects(
      f.tools.get('d2e_state').execute({}, testExec()),
      /Cannot reach 3D2Everything|redirect/i,
    )
    assert.equal(f.requests.length, 1)
    assert.equal(f.requests[0].url, '/v1/projects/state')
  } finally {
    await f.cleanup()
  }
})

test('malformed controlFile configuration fails at activation', () => {
  assert.throws(
    () => apply({ effect: () => {}, tools: { register: () => () => {} } }, { controlFile: '   ' }),
    /controlFile must be a non-empty string path/,
  )
})

test('tool registrations are owned by effects and can be disposed', async () => {
  const f = await fixture(() => ok(STATE))
  try {
    let registered = 0
    const tools = new Map()
    const disposers = []
    apply({
      effect(factory) {
        registered += 1
        const dispose = factory()
        if (typeof dispose === 'function') disposers.push(dispose)
        return dispose
      },
      get(service) {
        if (service === 'storageDomain') {
          return { async open() { return { table: () => ({ get: () => undefined, put: async () => {}, delete: async () => {} }), close: async () => {} } } }
        }
        return undefined
      },
      tools: {
        register(definition) {
          tools.set(definition.name, definition)
          return () => tools.delete(definition.name)
        },
      },
    }, { controlFile: 'unused' })
    assert.equal(registered, 18) // 16 tools, one binding-store cleanup, one heartbeat
    assert.equal(tools.size, 16)
    for (const dispose of disposers) dispose()
    assert.equal(tools.size, 0)
  } finally {
    await f.cleanup()
  }
})

test('plugin activation sends presence heartbeats and stops them on disposal', async () => {
  const f = await fixture(() => ok(STATE))
  try {
    await new Promise((resolve) => setTimeout(resolve, 120))
    assert.equal(f.presenceBeats(), 1)
    assert.ok(f.tools.has('d2e_state'))
  } finally {
    await f.cleanup()
  }
})

test('Host panel routes report opt-in binding, child inheritance, bind and disable', async () => {
  const f = await fixture((_req, _body, stateData) => ok(stateData), {
    panelRoutes: true,
    state: STATE_TWO,
    bindings: { root: { projectId: 'demo', projectName: 'Demo' } },
    sessionsService: {
      get(id) {
        if (id === 'child-panel') return { id, header: { parentSession: 'root' } }
        if (id === 'root') return { id, header: {} }
        return undefined
      },
    },
  })
  try {
    const infoRoute = f.panelRoutes.get('/d2e-panel/session-info')
    assert.ok(infoRoute)
    assert.equal(infoRoute.auth, 'required')
    const info = await callRoute(infoRoute, 'GET', '/d2e-panel/session-info?sessionId=root')
    assert.equal(info.res.statusCode, 200)
    assert.equal(info.payload.connected, true)
    assert.equal(info.payload.enabled, true)
    assert.deepEqual(info.payload.binding, { projectId: 'demo', projectName: 'Demo' })
    assert.equal(info.payload.projects.length, 2)
    assert.equal(info.payload.activeProject.id, 'demo')

    const denied = await callRoute(infoRoute, 'GET', '/d2e-panel/session-info?sessionId=root', 'other')
    assert.equal(denied.res.statusCode, 403)

    const childInfo = await callRoute(
      infoRoute,
      'GET',
      '/d2e-panel/session-info?sessionId=child-panel',
    )
    assert.equal(childInfo.payload.enabled, true)
    assert.equal(childInfo.payload.binding.projectId, 'demo')

    const bindRoute = f.panelRoutes.get('/d2e-panel/bind')
    assert.ok(bindRoute)
    const bound = await callRoute(
      bindRoute,
      'POST',
      '/d2e-panel/bind?sessionId=root&projectId=other',
    )
    assert.equal(bound.res.statusCode, 200)
    assert.deepEqual(bound.payload.binding, { projectId: 'other', projectName: 'Other' })
    assert.deepEqual(f.bindings.get('root'), { projectId: 'other', projectName: 'Other' })
    assert.ok(f.requests.some((entry) => entry.url === '/v1/projects/active'))

    await f.tools.get('d2e_state').execute({}, testExec('root'))
    assert.equal(f.requests[f.requests.length - 1].body.projectId, 'other')

    const disableRoute = f.panelRoutes.get('/d2e-panel/disable')
    assert.ok(disableRoute)
    const disabled = await callRoute(disableRoute, 'POST', '/d2e-panel/disable?sessionId=root')
    assert.equal(disabled.res.statusCode, 200)
    assert.equal(f.bindings.has('root'), false)
    await assert.rejects(
      f.tools.get('d2e_state').execute({}, testExec('root')),
      /not enabled for this conversation/,
    )
  } finally {
    await f.cleanup()
  }
})

test('the Client half registers the composer control after the agent preset', async () => {
  const source = await import('node:fs/promises').then((fs) => fs.readFile(new URL('../client.js', import.meta.url), 'utf8'))
  let definition
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
  })
  assert.equal(definition.id, '@local/d2e-dsh')
  const react = {
    createElement() { return null },
    Fragment: {},
    useCallback: (value) => value,
    useEffect() {},
    useRef: (value) => ({ current: value }),
    useState: (value) => [value, () => {}],
  }
  const client = definition.factory((name) => {
    if (name === 'react') return react
    throw new Error(`unexpected module ${name}`)
  })
  assert.deepEqual(Array.from(client.inject), ['slots', 'locale'])
  const registered = []
  let dictionaries
  client.apply({
    effect(factory) { factory() },
    locale: {
      register(namespace, values) {
        dictionaries = { namespace, values }
        return () => {}
      },
    },
    slots: {
      inject(name, factory) {
        factory()
      },
      register(options, component) {
        registered.push({ options, component })
        return () => {}
      },
    },
  })
  assert.equal(dictionaries.namespace, 'd2e-project')
  assert.equal(typeof dictionaries.values.zh.title, 'string')
  assert.equal(typeof dictionaries.values.en.title, 'string')
  assert.equal(registered.length, 1)
  assert.equal(registered[0].options.name, 'conversation.input.left')
  assert.equal(registered[0].options.id, 'd2e-project-control')
  assert.equal(registered[0].options.order, 10)
  assert.equal(registered[0].options.locale, 'd2e-project')
  assert.equal(typeof registered[0].component, 'function')
  assert.equal(registered.some((entry) => entry.options.name === 'conversation.chat.turnTail'), false)
})
