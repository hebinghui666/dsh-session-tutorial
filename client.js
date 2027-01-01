/**
 * dsh-session-tutorial — browser half.
 *
 * Three seats, all additive:
 * - `sidebar.panellist` + `main`: the studio page (pick a session, generate,
 *   read the verified steps, copy / download / save the tutorial).
 * - `conversation.session.header.actions`: a small "教程" shortcut that opens
 *   the studio with the current session selected and starts the draft.
 *
 * Every fact comes from the Host half over `api/session-tutorial`; the browser
 * never parses a session log itself.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-tutorial',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'session-tutorial'
    const PANEL_ID = 'session-tutorial'
    const API = 'api/session-tutorial'

    const zh = {
      nav: '会话转教程',
      title: '会话转教程',
      subtitle: '把一次成功的 DSH 会话整理成带证据的教程：步骤、命令、改动、验证，全部来自会话事件，不调用模型。',
      session: '会话',
      choose: '选择一个会话…',
      scope: '范围',
      scopeAll: '全部轮次',
      scopeLast: '仅最后一轮',
      generate: '生成教程',
      generating: '正在整理…',
      pickSession: '先选择一个会话',
      sessionsLoading: '正在读取会话列表…',
      sessionsEmpty: '没有可用的会话',
      sessionsError: '读取会话列表失败',
      manual: '或粘贴会话 id',
      manualPlaceholder: 'session-…',
      goal: '目标',
      checks: '验证',
      steps: '步骤',
      chapters: '章节',
      evidence: '证据',
      output: '输出',
      copy: '复制 Markdown',
      copied: '已复制 Markdown',
      copyFailed: '复制失败，请手动选择文本',
      download: '下载 .md',
      save: '保存到教程库',
      saving: '保存中…',
      saved: '已保存到教程库',
      export: '导出到磁盘',
      exported: '已导出：{path}',
      saveFirst: '先保存到教程库，才能导出到磁盘',
      savedTitle: '已保存的教程',
      noSaved: '还没有保存过教程。生成一篇后点「保存到教程库」。',
      open: '打开',
      remove: '删除',
      confirmDelete: '确认删除',
      refresh: '刷新',
      refreshSessions: '刷新列表',
      summary: '会话小结',
      pitfalls: '坑与解决',
      resolved: '已解决',
      unresolved: '未解决',
      sources: '参考来源',
      noChapters: '这次会话里没有可复述的步骤。',
      error: '出错了',
      headerTooltip: '把这段会话整理成教程',
      headerLabel: '教程',
      omitted: '省略了 {n} 个较早的章节',
      gap: '…省略 {n} 个步骤',
      generated: '教程已生成，可复制、下载或保存。',
      stepsCount: '{n} 个步骤',
      chaptersCount: '{n} 个章节',
      ok: '通过',
      warn: '提醒',
      fail: '失败',
      unknown: '未核验',
      statusPass: '成功',
      statusError: '失败',
      duration: '{n} ms',
      seq: 'seq {n}',
      live: '运行中',
      loadTutorialFailed: '读取教程失败',
      deleteFailed: '删除失败',
      exportFailed: '导出失败',
      saveFailed: '保存失败',
      draftFailed: '生成失败',
      warnShort: '提醒',
      failShort: '失败',
    }

    const en = {
      nav: 'Session tutorial',
      title: 'Session to tutorial',
      subtitle: 'Turn one successful DSH session into an evidence-backed tutorial: steps, commands, edits and checks, all read from the session events with no model call.',
      session: 'Session',
      choose: 'Pick a session…',
      scope: 'Scope',
      scopeAll: 'All turns',
      scopeLast: 'Last turn only',
      generate: 'Generate tutorial',
      generating: 'Reading…',
      pickSession: 'Pick a session first',
      sessionsLoading: 'Loading sessions…',
      sessionsEmpty: 'No sessions available',
      sessionsError: 'Could not load sessions',
      manual: 'Or paste a session id',
      manualPlaceholder: 'session-…',
      goal: 'Goal',
      checks: 'Checks',
      steps: 'Steps',
      chapters: 'Chapters',
      evidence: 'Evidence',
      output: 'Output',
      copy: 'Copy Markdown',
      copied: 'Markdown copied',
      copyFailed: 'Copy failed — select the text manually',
      download: 'Download .md',
      save: 'Save to library',
      saving: 'Saving…',
      saved: 'Saved to the library',
      export: 'Export to disk',
      exported: 'Exported: {path}',
      saveFirst: 'Save to the library before exporting to disk',
      savedTitle: 'Saved tutorials',
      noSaved: 'No saved tutorials yet. Generate one, then click "Save to library".',
      open: 'Open',
      remove: 'Delete',
      confirmDelete: 'Confirm delete',
      refresh: 'Refresh',
      refreshSessions: 'Reload list',
      summary: 'Session summary',
      pitfalls: 'Pitfalls and fixes',
      resolved: 'Resolved',
      unresolved: 'Unresolved',
      sources: 'Sources',
      noChapters: 'This session has no step that can be repeated.',
      error: 'Something went wrong',
      headerTooltip: 'Turn this session into a tutorial',
      headerLabel: 'Tutorial',
      omitted: '{n} earlier chapters omitted',
      gap: '…{n} steps omitted',
      generated: 'Tutorial ready — copy, download or save it.',
      stepsCount: '{n} steps',
      chaptersCount: '{n} chapters',
      ok: 'pass',
      warn: 'warn',
      fail: 'fail',
      unknown: 'unverified',
      statusPass: 'ok',
      statusError: 'failed',
      duration: '{n} ms',
      seq: 'seq {n}',
      live: 'live',
      loadTutorialFailed: 'Could not read the tutorial',
      deleteFailed: 'Delete failed',
      exportFailed: 'Export failed',
      saveFailed: 'Save failed',
      draftFailed: 'Draft failed',
      warnShort: 'warn',
      failShort: 'fail',
    }

    // ---------------------------------------------------------------------
    // Theme tokens. Only `--dsw-alias-*` variables, so light/dark switching
    // keeps working.
    // ---------------------------------------------------------------------
    const C = {
      text: 'var(--dsw-alias-label-primary)',
      dim: 'var(--dsw-alias-label-secondary)',
      faint: 'var(--dsw-alias-state-idle-primary)',
      border: 'var(--dsw-alias-border-l1)',
      borderStrong: 'var(--dsw-alias-border-l2)',
      surface: 'var(--dsw-alias-bg-layer-1)',
      surface2: 'var(--dsw-alias-bg-layer-2)',
      base: 'var(--dsw-alias-bg-base)',
      accent: 'var(--dsw-alias-brand-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      err: 'var(--dsw-alias-state-error-primary)',
    }

    const t = (size, weight, color) => ({
      fontSize: size,
      fontWeight: weight ?? 400,
      color: color ?? C.text,
      lineHeight: 1.5,
    })

    // The primary action uses the accent as *text* on a neutral surface rather
    // than as a fill under white text: a theme may set the accent to a light
    // colour (this skin does), which would make white-on-accent unreadable.
    const btn = (variant, disabled) => ({
      appearance: 'none',
      border: `1px solid ${variant === 'primary' ? C.accent : C.border}`,
      background: variant === 'primary' ? C.surface2 : 'transparent',
      color: variant === 'primary' ? C.accent : C.text,
      borderRadius: 8,
      padding: '6px 12px',
      fontSize: 13,
      lineHeight: 1.4,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.5 : 1,
      fontFamily: 'inherit',
      whiteSpace: 'nowrap',
    })

    const card = {
      border: `1px solid ${C.border}`,
      borderRadius: 12,
      background: C.surface,
      padding: 16,
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
    }

    const mono = {
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
      fontSize: 12,
      lineHeight: 1.55,
    }

    const statusColor = (status) => (status === 'pass' ? C.ok : status === 'warn' ? C.warn : status === 'fail' ? C.err : C.faint)
    const statusMark = (status) => (status === 'pass' ? '✓' : status === 'warn' ? '!' : status === 'fail' ? '✕' : '?')

    // ---------------------------------------------------------------------
    // API
    // ---------------------------------------------------------------------
    async function api(path, init) {
      const response = await fetch(`${API}/${path}`, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
        signal: AbortSignal.timeout(120_000),
      })
      const body = await response.json().catch(() => undefined)
      if (!response.ok || body === undefined || body.ok !== true) {
        throw new Error(typeof body?.error === 'string' ? body.error : `HTTP ${response.status}`)
      }
      return body
    }

    const post = (path, payload) => api(path, { method: 'POST', body: JSON.stringify(payload) })

    function errorText(error) {
      return error instanceof Error ? error.message : String(error)
    }

    function fmtDate(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return ''
      const date = new Date(value)
      const pad = (n) => String(n).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function fmtClock(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return ''
      const date = new Date(value)
      const pad = (n) => String(n).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    function shortPath(path, max = 42) {
      const value = String(path ?? '')
      if (value.length <= max) return value
      return `…${value.slice(-(max - 1))}`
    }

    function slug(text) {
      const value = String(text ?? 'tutorial')
        .replace(/[\\/:*?"<>|]/g, ' ')
        .trim()
        .replace(/\s+/g, '-')
      return value === '' ? 'tutorial' : value.slice(0, 60)
    }

    // ---------------------------------------------------------------------
    // Shared studio state: a header action can ask the page to open a session.
    // ---------------------------------------------------------------------
    let ctxRef = { current: undefined }
    const studio = {
      pending: null,
      version: 0,
      listeners: new Set(),
      open(sessionId) {
        studio.pending = { sessionId, token: (studio.pending?.token ?? 0) + 1 }
        studio.version += 1
        for (const listener of studio.listeners) listener()
        try {
          ctxRef.current?.layout?.selectPanel?.(PANEL_ID)
        } catch {
          // Navigation is best effort; the page can still be opened from the sidebar.
        }
      },
    }

    function useStudioVersion() {
      return React.useSyncExternalStore(
        (listener) => {
          studio.listeners.add(listener)
          return () => studio.listeners.delete(listener)
        },
        () => studio.version,
      )
    }

    // ---------------------------------------------------------------------
    // Glyph
    // ---------------------------------------------------------------------
    function TutorialGlyph({ size }) {
      const edge = size ?? 16
      return h(
        'svg',
        { width: edge, height: edge, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M6 3.5h8.5L19 8v12.5H6z' }),
        h('path', { d: 'M14 3.5V8h5' }),
        h('path', { d: 'M9 12.5h5M9 16h3' }),
        h('path', { d: 'M18.5 13.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z', fill: 'currentColor', stroke: 'none' }),
      )
    }

    // ---------------------------------------------------------------------
    // Session header shortcut
    // ---------------------------------------------------------------------
    function HeaderAction(props) {
      const tr = typeof props.tr === 'function' ? props.tr : (key) => key
      const [hover, setHover] = React.useState(false)
      const { sessionId } = props
      return h(
        'button',
        {
          type: 'button',
          title: tr('headerTooltip'),
          'aria-label': tr('headerTooltip'),
          onClick: () => studio.open(sessionId),
          onMouseEnter: () => setHover(true),
          onMouseLeave: () => setHover(false),
          style: {
            appearance: 'none',
            flex: 'none',
            width: 28,
            height: 28,
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'none',
            borderRadius: 8,
            background: hover ? C.surface2 : 'transparent',
            color: C.dim,
            cursor: 'pointer',
          },
        },
        h(TutorialGlyph, { size: 16 }),
      )
    }

    // ---------------------------------------------------------------------
    // Studio page pieces
    // ---------------------------------------------------------------------
    function CheckRow({ check, tr }) {
      return h(
        'div',
        { style: { display: 'flex', gap: 10, alignItems: 'flex-start', padding: '6px 0' } },
        h(
          'span',
          { style: { flex: 'none', width: 18, textAlign: 'center', fontWeight: 700, color: statusColor(check.status) } },
          statusMark(check.status),
        ),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 } },
          h('span', { style: t(13, 500) }, check.label),
          h('span', { style: t(12, 400, C.dim) }, check.detail),
        ),
      )
    }

    function StepCard({ step, tr }) {
      const failed = step.status === 'error'
      return h(
        'div',
        {
          style: {
            border: `1px solid ${failed ? C.err : C.border}`,
            borderRadius: 10,
            background: C.base,
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { ...t(11, 600, C.dim), ...mono } }, step.label),
          h('span', { style: { ...t(13, 600), minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, step.title),
          h('span', { style: t(11, 500, failed ? C.err : C.ok) }, failed ? tr('statusError') : tr('statusPass')),
        ),
        step.kind === 'command' &&
          h(
            'pre',
            { style: { margin: 0, padding: '8px 10px', borderRadius: 8, background: C.surface2, border: `1px solid ${C.border}`, overflowX: 'auto', ...mono, color: C.text } },
            step.command,
          ),
        step.kind === 'edit' &&
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
            ...(step.paths ?? []).slice(0, 4).map((path) =>
              h('span', { key: path, title: path, style: { ...t(11, 400), ...mono, border: `1px solid ${C.border}`, borderRadius: 6, padding: '2px 6px', background: C.surface2 } }, shortPath(path, 60)),
            ),
            step.stats != null &&
              h('span', { style: t(11, 500, C.dim) }, `+${step.stats.added} / -${step.stats.removed}`),
          ),
        step.kind === 'tool' &&
          step.summary !== '' &&
          h('span', { style: t(12, 400, C.dim) }, `${step.tool} · ${step.summary}`),
        step.output !== '' &&
          h(
            'details',
            { style: { margin: 0 } },
            h('summary', { style: { ...t(11, 500, C.dim), cursor: 'pointer', userSelect: 'none' } }, tr('output')),
            h(
              'pre',
              { style: { margin: '6px 0 0', padding: '8px 10px', borderRadius: 8, background: C.surface2, border: `1px solid ${C.border}`, overflowX: 'auto', maxHeight: 200, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', ...mono, color: C.dim } },
              step.output,
            ),
          ),
        h(
          'div',
          { style: { display: 'flex', gap: 10, flexWrap: 'wrap', ...t(11, 400, C.faint) } },
          h('span', null, tr('seq', { n: step.seq })),
          h('span', null, fmtClock(step.time)),
          step.durationMs !== null && step.durationMs !== undefined && h('span', null, tr('duration', { n: step.durationMs })),
          step.exitCode !== null && step.exitCode !== undefined && step.exitCode !== 0 && h('span', { style: { color: C.err } }, `exit ${step.exitCode}`),
        ),
      )
    }

    function DraftView({ draft, busy, onCopy, onDownload, onSave, onExport, tr }) {
      const checks = Array.isArray(draft.checks) ? draft.checks : []
      const counts = { pass: 0, warn: 0, fail: 0, unknown: 0 }
      for (const check of checks) if (Object.hasOwn(counts, check.status)) counts[check.status] += 1
      const canSave = busy === '' && !draft.id
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(
          'div',
          { style: card },
          h('h2', { style: { margin: 0, ...t(17, 600) } }, draft.title),
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 8, ...t(11, 400, C.dim) } },
            h('span', { style: { ...mono, ...t(11, 400, C.dim) } }, draft.sessionId),
            draft.cwd !== '' && h('span', { title: draft.cwd }, shortPath(draft.cwd, 56)),
            h('span', null, `${tr('chaptersCount', { n: draft.stats?.chapters ?? 0 })} · ${tr('stepsCount', { n: draft.stats?.steps ?? 0 })}`),
            draft.model !== '' && draft.model !== '/' && h('span', null, draft.model),
          ),
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 6, ...t(11, 500) } },
            counts.pass > 0 && h('span', { style: { color: C.ok } }, `${tr('ok')} ${counts.pass}`),
            counts.warn > 0 && h('span', { style: { color: C.warn } }, `${tr('warnShort')} ${counts.warn}`),
            counts.fail > 0 && h('span', { style: { color: C.err } }, `${tr('failShort')} ${counts.fail}`),
            counts.unknown > 0 && h('span', { style: { color: C.faint } }, `${tr('unknown')} ${counts.unknown}`),
          ),
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
            h('button', { type: 'button', style: btn('ghost', busy !== ''), disabled: busy !== '', onClick: onCopy }, tr('copy')),
            h('button', { type: 'button', style: btn('ghost', busy !== ''), disabled: busy !== '', onClick: onDownload }, tr('download')),
            draft.id === undefined
              ? h('button', { type: 'button', style: btn('primary', !canSave), disabled: !canSave, onClick: onSave }, busy === 'save' ? tr('saving') : tr('save'))
              : h('span', { style: t(12, 500, C.ok) }, tr('saved')),
            draft.id !== undefined && h('button', { type: 'button', style: btn('ghost', busy !== ''), disabled: busy !== '', onClick: onExport }, tr('export')),
          ),
        ),

        h(
          'div',
          { style: card },
          h('div', { style: t(12, 600, C.dim) }, tr('goal')),
          h('div', { style: { ...t(13, 400), whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, draft.goal === '' ? '—' : draft.goal),
        ),

        h(
          'div',
          { style: card },
          h('div', { style: t(12, 600, C.dim) }, tr('checks')),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } }, ...checks.map((check) => h(CheckRow, { key: check.id, check, tr }))),
        ),

        draft.omittedChapters > 0 && h('div', { style: t(12, 400, C.dim) }, tr('omitted', { n: draft.omittedChapters })),

        (draft.chapters ?? []).length === 0
          ? h('div', { style: { ...card, ...t(13, 400, C.dim) } }, tr('noChapters'))
          : (draft.chapters ?? []).map((chapter) =>
              h(
                'div',
                { key: `chapter-${chapter.index}`, style: card },
                h('h3', { style: { margin: 0, ...t(15, 600), wordBreak: 'break-word' } }, `${chapter.index}. ${chapter.title}`),
                chapter.prompt !== draft.goal && chapter.prompt !== '' &&
                  h('div', { style: { borderLeft: `3px solid ${C.borderStrong}`, paddingLeft: 10, ...t(12, 400, C.dim), whiteSpace: 'pre-wrap' } }, chapter.prompt),
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                  ...(chapter.steps ?? []).map((step, index) =>
                    step.kind === 'gap'
                      ? h('div', { key: `gap-${index}`, style: t(12, 400, C.faint) }, tr('gap', { n: step.omitted }))
                      : h(StepCard, { key: `${step.seq}-${index}`, step, tr }),
                  ),
                ),
                chapter.summary !== '' &&
                  h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: 4, borderTop: `1px solid ${C.border}`, paddingTop: 10 } },
                    h('span', { style: t(11, 600, C.dim) }, tr('summary')),
                    h('span', { style: { ...t(12, 400), whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, chapter.summary),
                  ),
                (chapter.pitfalls ?? []).length > 0 &&
                  h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: 6, borderTop: `1px solid ${C.border}`, paddingTop: 10 } },
                    h('span', { style: t(11, 600, C.dim) }, tr('pitfalls')),
                    ...chapter.pitfalls.map((entry, index) =>
                      h(
                        'div',
                        { key: `pitfall-${index}`, style: { display: 'flex', gap: 8, alignItems: 'flex-start', ...t(12, 400) } },
                        h('span', { style: { flex: 'none', color: entry.resolved ? C.ok : C.warn, fontWeight: 600 } }, entry.resolved ? '↺' : '!'),
                        h('span', { style: { minWidth: 0, wordBreak: 'break-word' } }, `${entry.tool}${entry.code ? ` · ${entry.code}` : ''} — ${entry.message}`),
                        h('span', { style: { flex: 'none', ...t(11, 500, entry.resolved ? C.ok : C.warn) } }, entry.resolved ? tr('resolved') : tr('unresolved')),
                      ),
                    ),
                  ),
              ),
            ),

        (draft.sources ?? []).length > 0 &&
          h(
            'div',
            { style: card },
            h('div', { style: t(12, 600, C.dim) }, tr('sources')),
            ...draft.sources.map((source, index) =>
              h(
                'div',
                { key: `source-${index}`, style: { display: 'flex', gap: 8, alignItems: 'baseline', ...t(12, 400) } },
                h('span', { style: { ...mono, color: C.dim, flex: 'none' } }, `${index + 1}.`),
                source.url !== ''
                  ? h('a', { href: source.url, target: '_blank', rel: 'noreferrer noopener', style: { color: C.accent, wordBreak: 'break-all', textDecoration: 'none' } }, source.url)
                  : h('span', null, source.title),
                source.statusCode !== null && source.statusCode !== undefined &&
                  h('span', { style: t(11, 400, source.statusCode >= 400 ? C.err : C.ok) }, `HTTP ${source.statusCode}`),
              ),
            ),
          ),
      )
    }

    function SavedList({ state, busy, onOpen, onRemove, tr }) {
      // Two-step delete: the first click arms the row (its label becomes
      // confirmDelete), a second click on the same row actually removes it.
      const [arming, setArming] = React.useState(null)
      const askRemove = (id) => {
        if (arming === id) {
          setArming(null)
          onRemove(id)
        } else {
          setArming(id)
        }
      }
      return h(
        'div',
        { style: card },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10 } }, h('span', { style: t(13, 600) }, tr('savedTitle'))),
        state.status === 'loading' && h('span', { style: t(12, 400, C.dim) }, tr('sessionsLoading')),
        state.status === 'ready' && state.items.length === 0 && h('span', { style: t(12, 400, C.dim) }, tr('noSaved')),
        (state.items ?? []).map((item) =>
          h(
            'div',
            { key: item.id, style: { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: `1px solid ${C.border}` } },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1, gap: 1 } },
              h('span', { style: { ...t(13, 500), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.title),
              h('span', { style: t(11, 400, C.dim) }, `${fmtDate(item.savedAt)} · ${tr('stepsCount', { n: item.steps })} · ${item.sessionId}`),
            ),
            h('button', { type: 'button', style: btn('ghost', busy !== ''), disabled: busy !== '', onClick: () => { setArming(null); onOpen(item.id) } }, tr('open')),
            h('button', { type: 'button', style: { ...btn('ghost', busy !== ''), ...(arming === item.id ? { color: C.err, borderColor: C.err } : {}) }, disabled: busy !== '', onClick: () => askRemove(item.id) }, arming === item.id ? tr('confirmDelete') : tr('remove')),
          ),
        ),
      )
    }

    // ---------------------------------------------------------------------
    // Studio page
    // ---------------------------------------------------------------------
    function StudioPanel(props) {
      const tr = typeof props.tr === 'function' ? props.tr : (key) => key
      const version = useStudioVersion()
      const [sessions, setSessions] = React.useState({ status: 'loading', items: [], error: '' })
      const [saved, setSaved] = React.useState({ status: 'idle', items: [] })
      const [selected, setSelected] = React.useState('')
      const [manual, setManual] = React.useState('')
      const [focus, setFocus] = React.useState('all')
      const [draft, setDraft] = React.useState(null)
      const [markdown, setMarkdown] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const consumed = React.useRef(null)

      const loadSessions = React.useCallback(async () => {
        setSessions((prev) => ({ ...prev, status: 'loading', error: '' }))
        try {
          const body = await api('sessions')
          setSessions({ status: 'ready', items: Array.isArray(body.sessions) ? body.sessions : [], error: '' })
        } catch (err) {
          setSessions({ status: 'error', items: [], error: errorText(err) })
        }
      }, [])

      const loadSaved = React.useCallback(async () => {
        setSaved((prev) => ({ ...prev, status: 'loading' }))
        try {
          const body = await api('tutorials')
          setSaved({ status: 'ready', items: Array.isArray(body.tutorials) ? body.tutorials : [] })
        } catch {
          setSaved({ status: 'ready', items: [] })
        }
      }, [])

      React.useEffect(() => {
        void loadSessions()
        void loadSaved()
      }, [loadSessions, loadSaved])

      React.useEffect(() => {
        if (selected === '' && sessions.status === 'ready' && sessions.items.length > 0) {
          setSelected(sessions.items[0].id)
        }
      }, [sessions, selected])

      const generate = React.useCallback(
        async (sessionId, focusMode) => {
          if (typeof sessionId !== 'string' || sessionId.trim() === '') {
            setError(tr('pickSession'))
            return
          }
          setBusy('draft')
          setError('')
          setNotice('')
          try {
            const body = await post('draft', { sessionId: sessionId.trim(), focus: focusMode })
            setDraft(body.draft)
            setMarkdown(typeof body.markdown === 'string' ? body.markdown : '')
            setNotice(tr('generated'))
          } catch (err) {
            setError(`${tr('draftFailed')}: ${errorText(err)}`)
          } finally {
            setBusy('')
          }
        },
        [tr],
      )

      // A header action asks the studio to open one session; do it once per click.
      React.useEffect(() => {
        const pending = studio.pending
        if (pending === null || consumed.current === pending.token) return
        consumed.current = pending.token
        setSelected(pending.sessionId)
        setManual('')
        void generate(pending.sessionId, 'all')
      }, [version, generate])

      const copy = async () => {
        try {
          await navigator.clipboard.writeText(markdown)
          setNotice(tr('copied'))
        } catch {
          setNotice(tr('copyFailed'))
        }
      }

      const download = () => {
        try {
          const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = `${slug(draft?.title)}.md`
          document.body.appendChild(link)
          link.click()
          link.remove()
          setTimeout(() => URL.revokeObjectURL(url), 2000)
        } catch (err) {
          setNotice(errorText(err))
        }
      }

      const save = async () => {
        if (draft === null || busy !== '') return
        setBusy('save')
        setError('')
        try {
          const body = await post('save', { draft })
          setDraft({ ...draft, id: body.id, savedAt: body.savedAt })
          if (typeof body.markdown === 'string') setMarkdown(body.markdown)
          setNotice(tr('saved'))
          await loadSaved()
        } catch (err) {
          setError(`${tr('saveFailed')}: ${errorText(err)}`)
        } finally {
          setBusy('')
        }
      }

      const exportFile = async () => {
        if (draft?.id === undefined || busy !== '') return
        setBusy('export')
        setError('')
        try {
          const body = await post('export', { id: draft.id, format: 'md' })
          setNotice(tr('exported', { path: body.path }))
        } catch (err) {
          setError(`${tr('exportFailed')}: ${errorText(err)}`)
        } finally {
          setBusy('')
        }
      }

      const openSaved = async (id) => {
        if (busy !== '') return
        setBusy('open')
        setError('')
        try {
          const body = await api(`tutorial?id=${encodeURIComponent(id)}`)
          setDraft(body.tutorial)
          setMarkdown(typeof body.markdown === 'string' ? body.markdown : '')
          if (typeof body.tutorial?.sessionId === 'string') setSelected(body.tutorial.sessionId)
          setNotice('')
        } catch (err) {
          setError(`${tr('loadTutorialFailed')}: ${errorText(err)}`)
        } finally {
          setBusy('')
        }
      }

      const removeSaved = async (id) => {
        if (busy !== '') return
        setBusy('remove')
        setError('')
        try {
          await api(`tutorial?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
          if (draft?.id === id) {
            setDraft(null)
            setMarkdown('')
          }
          await loadSaved()
        } catch (err) {
          setError(`${tr('deleteFailed')}: ${errorText(err)}`)
        } finally {
          setBusy('')
        }
      }

      const effectiveSelection = manual.trim() !== '' ? manual.trim() : selected
      const selectStyle = {
        appearance: 'none',
        border: `1px solid ${C.border}`,
        borderRadius: 8,
        background: C.base,
        color: C.text,
        padding: '6px 10px',
        fontSize: 13,
        fontFamily: 'inherit',
        minWidth: 0,
      }
      const labelStyle = t(12, 500, C.dim)

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minWidth: 0, minHeight: 0, color: C.text, background: C.base } },
        h(
          'div',
          { style: { flex: 1, minHeight: 0, overflowY: 'auto', scrollbarGutter: 'stable' } },
          h(
            'div',
            { style: { maxWidth: 960, margin: '0 auto', padding: '0 clamp(20px, 4vw, 48px) 48px' } },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 'calc(28px + var(--dsh-frame-top-clearance, 0px))', marginBottom: 24 } },
              h('h1', { style: { margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 500 } }, tr('title')),
              h('div', { style: t(13, 400, C.dim) }, tr('subtitle')),
            ),

            h(
              'div',
              { style: { ...card, marginBottom: 12 } },
              h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' } },
                h('span', { style: labelStyle }, tr('session')),
                h(
                  'select',
                  {
                    value: selected,
                    disabled: sessions.status !== 'ready' || busy !== '',
                    onChange: (event) => {
                      setSelected(event.target.value)
                      setManual('')
                    },
                    style: { ...selectStyle, flex: 1, minWidth: 240, maxWidth: 520 },
                  },
                  h('option', { value: '' }, sessions.status === 'loading' ? tr('sessionsLoading') : tr('choose')),
                  ...sessions.items.map((session) =>
                    h(
                      'option',
                      { key: session.id, value: session.id },
                      `${session.title !== '' ? session.title : session.id} · ${shortPath(session.cwd, 36)} · ${fmtDate(session.createdAt)}${session.live ? ` · ${tr('live')}` : ''}`,
                    ),
                  ),
                ),
                h('button', { type: 'button', style: btn('ghost', busy !== ''), disabled: busy !== '', onClick: () => void loadSessions() }, tr('refreshSessions')),
                h('span', { style: labelStyle }, tr('scope')),
                h(
                  'select',
                  { value: focus, onChange: (event) => setFocus(event.target.value), style: selectStyle },
                  h('option', { value: 'all' }, tr('scopeAll')),
                  h('option', { value: 'last-turn' }, tr('scopeLast')),
                ),
                h(
                  'button',
                  { type: 'button', style: btn('primary', busy !== ''), disabled: busy !== '', onClick: () => void generate(effectiveSelection, focus) },
                  busy === 'draft' ? tr('generating') : tr('generate'),
                ),
              ),
              h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' } },
                h('span', { style: labelStyle }, tr('manual')),
                h('input', {
                  type: 'text',
                  value: manual,
                  placeholder: tr('manualPlaceholder'),
                  spellCheck: false,
                  onChange: (event) => setManual(event.target.value),
                  style: { ...selectStyle, flex: 1, minWidth: 240, maxWidth: 520 },
                }),
              ),
              sessions.status === 'error' && h('span', { style: t(12, 400, C.err) }, `${tr('sessionsError')}: ${sessions.error}`),
              sessions.status === 'ready' && sessions.items.length === 0 && h('span', { style: t(12, 400, C.dim) }, tr('sessionsEmpty')),
            ),

            error !== '' && h('div', { style: { ...card, borderColor: C.err, marginBottom: 12 } }, h('span', { style: t(13, 500, C.err) }, error)),
            notice !== '' && h('div', { style: { ...card, marginBottom: 12, padding: '10px 16px' } }, h('span', { style: t(12, 500, C.ok), wordBreak: 'break-all' }, notice)),

            draft !== null &&
              h(DraftView, {
                draft,
                busy,
                tr,
                onCopy: () => void copy(),
                onDownload: () => download(),
                onSave: () => void save(),
                onExport: () => void exportFile(),
              }),

            h('div', { style: { height: 12 } }),
            h(SavedList, {
              state: saved,
              busy,
              tr,
              onOpen: (id) => void openSaved(id),
              onRemove: (id) => void removeSaved(id),
            }),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        ctxRef = { current: ctx }
        try {
          ctx.locale.register(NS, { zh, en })
        } catch {
          // A reload can land while an earlier instance still owns the
          // namespace; the dictionary is identical, so keep going.
        }
        const tr = (key, params) => ctx.locale.bind(NS)(key, params)

        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 46, label: () => tr('nav'), inject: () => ({ tr }) },
            (props) => h(TutorialGlyph, { size: props?.size ?? 16 }),
          ),
        )

        ctx.slots.inject('main', () =>
          ctx.slots.register(
            { name: 'main', key: PANEL_ID, inject: () => ({ tr }) },
            StudioPanel,
          ),
        )

        ctx.slots.inject('conversation.session.header.actions', () =>
          ctx.slots.register(
            { name: 'conversation.session.header.actions', id: 'session-tutorial', order: 40, label: () => tr('headerLabel'), inject: () => ({ tr }) },
            HeaderAction,
          ),
        )
      },
    }
  },
})
