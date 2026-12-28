window.__ModuleLoader__.load({
  id: '@local/d2e-dsh',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'd2e-project'
    const zh = {
      title: '3D2Everything',
      connected: '已连接',
      offline: 'd2e 未运行',
      loading: '正在读取项目…',
      enableHint: '启用后，这个对话里的 3D2Everything 工具才能操作项目。',
      boundTo: '已绑定项目',
      enableAndBind: '启用并绑定',
      changeBinding: '更改绑定',
      openProject: '打开项目',
      disable: '停用插件',
      disabled: '已停用',
      chooseProject: '绑定项目',
      noProjects: 'd2e 里还没有项目，请先在 d2e 新建项目。',
      invalidBinding: '绑定的项目不存在，请重新绑定。',
      readFailed: '无法读取 3D2Everything 状态',
      bindFailed: '绑定失败',
      retry: '重试',
      busy: '正在处理…',
      activeShown: 'd2e 当前显示',
      chipUnavailable: '3D2Everything（未启用）',
      chipAvailable: '3D2Everything',
    }
    const en = {
      title: '3D2Everything',
      connected: 'Connected',
      offline: 'd2e is not running',
      loading: 'Reading projects…',
      enableHint: 'Enable it so 3D2Everything tools can work in this conversation.',
      boundTo: 'Bound project',
      enableAndBind: 'Enable and bind',
      changeBinding: 'Change binding',
      openProject: 'Open project',
      disable: 'Disable plugin',
      disabled: 'Disabled',
      chooseProject: 'Project',
      noProjects: 'No projects exist in d2e yet. Create one in d2e first.',
      invalidBinding: 'The bound project no longer exists. Bind another project.',
      readFailed: 'Could not read 3D2Everything status',
      bindFailed: 'Could not bind the project',
      retry: 'Retry',
      busy: 'Working…',
      activeShown: 'd2e is showing',
      chipUnavailable: '3D2Everything (off)',
      chipAvailable: '3D2Everything',
    }

    async function readJson(response) {
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      if (!response.ok) {
        const message = typeof payload?.message === 'string'
          ? payload.message
          : typeof payload?.error?.message === 'string'
            ? payload.error.message
            : `HTTP ${response.status}`
        throw new Error(message)
      }
      if (payload === undefined) throw new Error('The plugin returned invalid JSON')
      return payload
    }

    async function fetchInfo(sessionId) {
      const response = await fetch(
        `d2e-panel/session-info?sessionId=${encodeURIComponent(sessionId)}`,
        { headers: { accept: 'application/json' } },
      )
      return await readJson(response)
    }

    async function bindProject(sessionId, projectId) {
      const params = new URLSearchParams({ sessionId, projectId })
      const response = await fetch(`d2e-panel/bind?${params.toString()}`, {
        method: 'POST',
        headers: { accept: 'application/json' },
      })
      return await readJson(response)
    }

    async function disableProject(sessionId) {
      const params = new URLSearchParams({ sessionId })
      const response = await fetch(`d2e-panel/disable?${params.toString()}`, {
        method: 'POST',
        headers: { accept: 'application/json' },
      })
      return await readJson(response)
    }

    const styles = {
      chip: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        height: '26px',
        maxWidth: '260px',
        padding: '0 8px',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '7px',
        background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: '12px',
        fontFamily: 'inherit',
        cursor: 'pointer',
      },
      chipActive: { color: 'var(--dsw-alias-label-primary)' },
      chipText: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      dot: { width: '7px', height: '7px', borderRadius: '50%', flex: '0 0 auto' },
      overlay: {
        position: 'fixed',
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        zIndex: 1000,
        background: 'transparent',
      },
      popover: {
        position: 'fixed',
        zIndex: 1001,
        width: '336px',
        boxSizing: 'border-box',
        padding: '12px',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: '10px',
        background: 'var(--dsw-alias-bg-overlay)',
        color: 'var(--dsw-alias-label-primary)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.22)',
        fontSize: '13px',
        lineHeight: 1.45,
        fontFamily: 'inherit',
        overflowY: 'auto',
      },
      header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' },
      heading: { display: 'flex', alignItems: 'center', gap: '7px', fontWeight: 600 },
      meta: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' },
      body: { marginTop: '9px' },
      hint: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' },
      warning: { color: 'var(--dsw-alias-state-warn-primary)', fontSize: '12px', marginTop: '6px' },
      error: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px', marginTop: '8px' },
      field: { display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '10px' },
      label: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' },
      select: {
        width: '100%',
        height: '30px',
        padding: '0 8px',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '7px',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '13px',
        fontFamily: 'inherit',
      },
      actions: { display: 'flex', alignItems: 'center', gap: '7px', marginTop: '12px', flexWrap: 'wrap' },
      primary: {
        height: '30px',
        padding: '0 12px',
        border: '1px solid var(--dsw-alias-brand-primary)',
        borderRadius: '7px',
        background: 'var(--dsw-alias-brand-primary)',
        color: 'var(--dsw-alias-bg-base)',
        fontSize: '13px',
        fontFamily: 'inherit',
        cursor: 'pointer',
      },
      secondary: {
        height: '30px',
        padding: '0 10px',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '7px',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '13px',
        fontFamily: 'inherit',
        cursor: 'pointer',
      },
      link: {
        border: 'none',
        background: 'transparent',
        color: 'var(--dsw-alias-brand-primary)',
        padding: 0,
        fontFamily: 'inherit',
        fontSize: '12px',
        cursor: 'pointer',
      },
    }

    function ProjectControl(props) {
      const { sessionId, t } = props
      const Portal = props.useDocumentPortal()
      const tr = (key) => (typeof t === 'function' ? t(key) : key)
      const [info, setInfo] = useState(null)
      const [error, setError] = useState(null)
      const [open, setOpen] = useState(false)
      const [anchor, setAnchor] = useState(null)
      const [selected, setSelected] = useState('')
      const [busy, setBusy] = useState(false)
      const seqRef = useRef(0)

      const load = useCallback(async (reportError) => {
        const seq = ++seqRef.current
        try {
          const next = await fetchInfo(sessionId)
          if (seq !== seqRef.current) return
          setInfo(next)
          setError(null)
        } catch (caught) {
          if (seq !== seqRef.current) return
          if (reportError) {
            setError(caught instanceof Error ? caught.message : String(caught))
          }
        }
      }, [sessionId])

      useEffect(() => {
        setInfo(null)
        setError(null)
        setOpen(false)
        setSelected('')
        void load(true)
        const timer = setInterval(() => {
          void load(false)
        }, 5000)
        return () => clearInterval(timer)
      }, [load, sessionId])

      useEffect(() => {
        if (info === null) return
        setSelected((current) => current
          || info.binding?.projectId
          || info.activeProject?.id
          || info.projects?.[0]?.id
          || '')
      }, [info])

      useEffect(() => {
        if (!open) return
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            setOpen(false)
          }
        }
        const close = () => setOpen(false)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('resize', close)
        window.addEventListener('scroll', close, true)
        return () => {
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('resize', close)
          window.removeEventListener('scroll', close, true)
        }
      }, [open])

      const toggle = (event) => {
        if (open) {
          setOpen(false)
          return
        }
        const rect = event.currentTarget.getBoundingClientRect()
        const width = Math.min(336, window.innerWidth - 16)
        setAnchor({
          left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8)),
          bottom: Math.max(8, window.innerHeight - rect.top + 8),
          maxHeight: Math.max(180, Math.min(420, rect.top - 24)),
          width,
        })
        setSelected(info?.binding?.projectId
          ?? info?.activeProject?.id
          ?? info?.projects?.[0]?.id
          ?? '')
        setError(null)
        setOpen(true)
        void load(true)
      }

      const submit = async () => {
        if (busy || selected === '') return
        setBusy(true)
        setError(null)
        try {
          const result = await bindProject(sessionId, selected)
          setInfo((previous) => ({
            ...(previous ?? {}),
            enabled: true,
            connected: true,
            binding: result.binding,
            bindingValid: true,
            activeProject: previous?.projects?.find((project) => project.id === selected)
              ? { id: selected, name: previous.binding?.projectId === selected
                ? previous.binding.projectName
                : previous.projects.find((project) => project.id === selected).name }
              : previous?.activeProject ?? null,
          }))
          setOpen(false)
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setBusy(false)
        }
      }

      const disable = async () => {
        if (busy) return
        setBusy(true)
        setError(null)
        try {
          await disableProject(sessionId)
          setInfo((previous) => ({
            ...(previous ?? {}),
            enabled: false,
            binding: null,
            bindingValid: true,
          }))
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setBusy(false)
        }
      }

      if (typeof sessionId !== 'string' || sessionId === '') return null

      const connected = info?.connected === true
      const enabled = info?.enabled === true
      const binding = info?.binding ?? null
      const projects = info?.projects ?? []
      const active = info?.activeProject ?? null
      const invalid = enabled && info?.bindingValid === false
      const selectable = projects.some((project) => project.id === selected) ? selected : ''
      const dotColor = enabled
        ? connected && !invalid
          ? 'var(--dsw-alias-state-success-primary)'
          : 'var(--dsw-alias-state-error-primary)'
        : 'var(--dsw-alias-state-idle-primary)'
      const chipLabel = enabled && binding !== null
        ? `${tr('title')} · ${binding.projectName}`
        : tr('title')
      const buttonLabel = enabled
        ? selectable === binding?.projectId ? tr('openProject') : tr('changeBinding')
        : tr('enableAndBind')
      const canSubmit = !busy && connected && selectable !== '' && projects.length > 0

      const popover = anchor === null ? null : h(Portal, null,
        h('div', {
          style: styles.overlay,
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) setOpen(false)
          },
        }),
        h('div', {
          role: 'dialog',
          'aria-label': tr('title'),
          style: {
            ...styles.popover,
            left: `${anchor.left}px`,
            bottom: `${anchor.bottom}px`,
            width: `${anchor.width}px`,
            maxHeight: `${anchor.maxHeight}px`,
          },
        },
        h('div', { style: styles.header },
          h('div', { style: styles.heading },
            h('span', { style: { ...styles.dot, background: dotColor }, 'aria-hidden': true }),
            h('span', null, tr('title')),
          ),
          info === null
            ? null
            : h('span', { style: styles.meta }, connected ? tr('connected') : tr('offline')),
        ),
        info === null
          ? error !== null
            ? h('div', { style: styles.error, role: 'alert' }, `${tr('readFailed')}: ${error}`)
            : h('div', { style: { ...styles.hint, marginTop: '9px' } }, tr('loading'))
          : h(React.Fragment, null,
              !connected
                ? h('div', { style: styles.error, role: 'status' }, tr('offline'))
                : null,
              enabled && binding !== null
                ? h('div', { style: styles.body },
                    h('span', { style: styles.meta }, `${tr('boundTo')}：`),
                    h('strong', null, binding.projectName),
                    invalid
                      ? h('div', { style: styles.warning }, tr('invalidBinding'))
                      : null,
                  )
                : h('div', { style: { ...styles.hint, marginTop: '9px' } }, tr('enableHint')),
              connected && projects.length === 0
                ? h('div', { style: styles.warning }, tr('noProjects'))
                : null,
              connected && projects.length > 0
                ? h('div', { style: styles.field },
                    h('label', {
                      style: styles.label,
                      htmlFor: `d2e-project-select-${sessionId}`,
                    }, tr('chooseProject')),
                    h('select', {
                      id: `d2e-project-select-${sessionId}`,
                      style: styles.select,
                      value: selectable,
                      disabled: busy,
                      onChange: (event) => setSelected(event.target.value),
                    }, projects.map((project) => h('option', {
                      key: project.id,
                      value: project.id,
                    }, project.name === project.id ? project.name : `${project.name} · ${project.id}`))),
                  )
                : null,
              active !== null && enabled && binding !== null && active.id !== binding.projectId
                ? h('div', { style: styles.warning },
                    `${tr('activeShown')}：${active.name}`)
                : null,
              error !== null
                ? h('div', { style: styles.error, role: 'alert' }, `${tr('bindFailed')}: ${error}`)
                : null,
              h('div', { style: styles.actions },
                h('button', {
                  type: 'button',
                  style: styles.primary,
                  disabled: !canSubmit,
                  onClick: () => { void submit() },
                }, busy ? tr('busy') : buttonLabel),
                enabled
                  ? h('button', {
                      type: 'button',
                      style: styles.secondary,
                      disabled: busy,
                      onClick: () => { void disable() },
                    }, tr('disable'))
                  : null,
                !connected
                  ? h('button', {
                      type: 'button',
                      style: styles.link,
                      disabled: busy,
                      onClick: () => { void load(true) },
                    }, tr('retry'))
                  : null,
              ),
            ),
        ),
      )

      return h(React.Fragment, null,
        h('button', {
          type: 'button',
          style: { ...styles.chip, ...(enabled ? styles.chipActive : {}) },
          title: enabled && binding !== null
            ? `${tr('title')} · ${binding.projectName}`
            : tr('chipUnavailable'),
          'aria-label': enabled && binding !== null
            ? `${tr('title')} · ${binding.projectName}`
            : tr('chipUnavailable'),
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          'data-d2e-project-control': true,
          onClick: toggle,
        },
        h('span', { style: { ...styles.dot, background: dotColor }, 'aria-hidden': true }),
        h('span', { style: styles.chipText }, chipLabel),
        ),
        open ? popover : null,
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }))
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'd2e-project-control',
          order: 10,
          locale: NS,
        }, ProjectControl))
      },
    }
  },
})
