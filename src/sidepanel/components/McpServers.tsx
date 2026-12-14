import { useState } from 'react';
import type { McpHeader, McpServerConfig, McpTransport } from '../../shared/types';
import type { McpToolInfo } from '../../shared/mcp';
import { probeMcpServer } from '../../shared/mcp';
import { Button, IconButton, Spinner, Switch, TextInput } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { Picker } from '../../ui/Picker';

interface McpServersProps {
  servers: McpServerConfig[];
  onChange: (servers: McpServerConfig[]) => void;
}

type ProbeState =
  | { status: 'idle' }
  | { status: 'running'; step: string }
  | { status: 'ok'; tools: McpToolInfo[]; serverInfo?: string | null }
  | { status: 'error'; error: string };

const TRANSPORTS: Array<{ value: McpTransport; label: string }> = [
  { value: 'http', label: 'Streamable HTTP' },
  { value: 'sse', label: 'SSE（旧版）' },
];

const EMPTY_DRAFT: McpServerConfig = {
  id: '',
  name: '',
  url: '',
  transport: 'http',
  headers: [],
  enabled: true,
};

/** Tool descriptions are all over the place; keep the list readable. */
const DESCRIPTION_LIMIT = 96;
/** How many tools an unexpanded card shows. */
const PREVIEW_TOOLS = 3;

function labelOf(transport: McpTransport): string {
  return transport === 'sse' ? 'SSE' : 'HTTP';
}

function clampDescription(text: string | undefined): string {
  if (!text) return '';
  const value = text.replace(/\s+/g, ' ').trim();
  return value.length > DESCRIPTION_LIMIT ? `${value.slice(0, DESCRIPTION_LIMIT)}…` : value;
}

export function McpServers({ servers, onChange }: McpServersProps) {
  const [draft, setDraft] = useState<McpServerConfig | null>(null);
  const [probing, setProbing] = useState<Record<string, ProbeState>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const clearProbe = (id: string) =>
    setProbing((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });

  const saveDraft = () => {
    if (!draft) return;
    const url = draft.url.trim();
    if (!url) return;
    const name = draft.name.trim() || new URL(url).host;
    // Blank rows are just scaffolding while typing.
    const headers = draft.headers
      .map((header) => ({ name: header.name.trim(), value: header.value }))
      .filter((header) => header.name);

    if (draft.id) {
      onChange(servers.map((server) => (server.id === draft.id ? { ...draft, url, name, headers } : server)));
      // The endpoint may have changed: forget the previous tool list.
      clearProbe(draft.id);
      setExpanded((previous) => ({ ...previous, [draft.id]: false }));
    } else {
      onChange([...servers, { ...draft, id: crypto.randomUUID(), url, name, headers }]);
    }
    setDraft(null);
  };

  const remove = (id: string) => {
    onChange(servers.filter((server) => server.id !== id));
    clearProbe(id);
    setExpanded((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  };

  const connect = async (server: McpServerConfig) => {
    setProbing((previous) => ({ ...previous, [server.id]: { status: 'running', step: '连接中' } }));
    try {
      const result = await probeMcpServer(server, {
        onStep: (step) =>
          setProbing((previous) => ({ ...previous, [server.id]: { status: 'running', step } })),
      });
      setProbing((previous) => ({
        ...previous,
        [server.id]: {
          status: 'ok',
          tools: result.tools,
          serverInfo: result.serverInfo?.name ?? null,
        },
      }));
      setExpanded((previous) => ({ ...previous, [server.id]: false }));
    } catch (error) {
      // Keep the raw message: MCP servers have very different error shapes and
      // rewriting them would hide what actually went wrong.
      const message = error instanceof Error ? error.message : String(error);
      setProbing((previous) => ({ ...previous, [server.id]: { status: 'error', error: message } }));
    }
  };

  const form = (config: McpServerConfig, isNew: boolean) => {
    const patchHeader = (index: number, patch: Partial<McpHeader>) =>
      setDraft({
        ...config,
        headers: config.headers.map((header, position) => (position === index ? { ...header, ...patch } : header)),
      });

    return (
      <div className="mcp-form">
        <div className="mcp-form-row">
          <span className="mcp-form-label">名称</span>
          <TextInput
            value={config.name}
            placeholder="例如 本地文件系统"
            onChange={(event) => setDraft({ ...config, name: event.target.value })}
          />
        </div>
        <div className="mcp-form-row">
          <span className="mcp-form-label">传输</span>
          <Picker
            value={config.transport}
            options={TRANSPORTS}
            onChange={(value) => setDraft({ ...config, transport: value as McpTransport })}
          />
        </div>
        <div className="mcp-form-row">
          <span className="mcp-form-label">地址</span>
          <TextInput
            value={config.url}
            spellCheck={false}
            placeholder="http://127.0.0.1:8787/mcp"
            onChange={(event) => setDraft({ ...config, url: event.target.value })}
          />
        </div>

        {/^https:\/\//i.test(config.url.trim()) ? (
          <p className="mcp-form-hint">
            自签名证书没法在扩展里跳过校验（浏览器没给这个开关）。自测时用
            <code>http://127.0.0.1:端口</code>，或先跑 <code>mkcert -install</code> 让系统信任它。
          </p>
        ) : null}

        <div className="mcp-headers">
          <div className="mcp-headers-head">
            <span>请求头</span>
            <span className="mcp-headers-note">同名的会覆盖默认值，如 Authorization、X-Api-Key</span>
          </div>

          {config.headers.length === 0 ? (
            <p className="mcp-headers-empty">没有额外请求头。</p>
          ) : null}

          {config.headers.map((header, index) => (
            <div className="mcp-header-row" key={index}>
              <TextInput
                value={header.name}
                spellCheck={false}
                placeholder="Authorization"
                aria-label={`请求头 ${index + 1} 名称`}
                onChange={(event) => patchHeader(index, { name: event.target.value })}
              />
              <TextInput
                value={header.value}
                spellCheck={false}
                placeholder="Bearer sk-…"
                aria-label={`请求头 ${index + 1} 值`}
                onChange={(event) => patchHeader(index, { value: event.target.value })}
              />
              <IconButton
                icon="close"
                label="删除这个请求头"
                size={12}
                onClick={() =>
                  setDraft({ ...config, headers: config.headers.filter((_, position) => position !== index) })
                }
              />
            </div>
          ))}

          <Button
            size="sm"
            variant="ghost"
            icon="plus"
            onClick={() => setDraft({ ...config, headers: [...config.headers, { name: '', value: '' }] })}
          >
            添加请求头
          </Button>
        </div>

        <div className="mcp-form-actions">
          <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
            取消
          </Button>
          <Button size="sm" variant="primary" onClick={saveDraft} disabled={!config.url.trim()}>
            {isNew ? '保存' : '保存修改'}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="mcp">
      {servers.length === 0 && !draft ? (
        <p className="mcp-empty">还没有 MCP 服务器。添加一个后可以连接并查看它提供的工具。</p>
      ) : null}

      {servers.map((server) => {
        const state = probing[server.id] ?? { status: 'idle' };
        const editing = draft?.id === server.id && draft !== null;

        return (
          <div key={server.id} className="mcp-card" data-enabled={server.enabled}>
            {editing && draft ? (
              form(draft, false)
            ) : (
              <>
                <div className="mcp-head">
                  <span className="mcp-name" title={server.name}>
                    {server.name}
                  </span>
                  <span className="mcp-badge">{labelOf(server.transport)}</span>
                  <Switch
                    checked={server.enabled}
                    onChange={(value) =>
                      onChange(
                        servers.map((item) => (item.id === server.id ? { ...item, enabled: value } : item)),
                      )
                    }
                    label={`启用 ${server.name}`}
                  />
                </div>
                <div className="mcp-url" title={server.url}>
                  {server.url}
                </div>
                {(server.headers ?? []).length > 0 ? (
                  <div className="mcp-headers-badge" title="请求头名称（值不在界面上显示）">
                    请求头：{(server.headers ?? []).map((header) => header.name).join(' · ')}
                  </div>
                ) : null}

                <div className="mcp-actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void connect(server)}
                    disabled={state.status === 'running'}
                  >
                    {state.status === 'running' ? <Spinner size={12} /> : <Icon name="refresh" size={12} />}
                    {state.status === 'running' ? state.step : '连接'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDraft({ ...server })}>
                    编辑
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(server.id)}>
                    删除
                  </Button>
                </div>

                {state.status === 'ok' ? (
                  <div className="mcp-result" data-state="ok">
                    <div className="mcp-result-head">
                      已连接{state.serverInfo ? ` · ${state.serverInfo}` : ''} · {state.tools.length} 个工具
                    </div>
                    {state.tools.length === 0 ? (
                      <div className="mcp-tool-desc">这个服务器没有声明任何工具。</div>
                    ) : (
                      <>
                        <ul className="mcp-tools">
                          {(expanded[server.id] ? state.tools : state.tools.slice(0, PREVIEW_TOOLS)).map((tool) => (
                            <li key={tool.name}>
                              <span className="mcp-tool-name">{tool.title || tool.name}</span>
                              {tool.title && tool.title !== tool.name ? (
                                <span className="mcp-tool-id">{tool.name}</span>
                              ) : null}
                              {tool.description ? (
                                <span className="mcp-tool-desc" title={tool.description}>
                                  {clampDescription(tool.description)}
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                        {state.tools.length > PREVIEW_TOOLS ? (
                          <button
                            type="button"
                            className="mcp-more"
                            onClick={() =>
                              setExpanded((previous) => ({ ...previous, [server.id]: !previous[server.id] }))
                            }
                          >
                            {expanded[server.id]
                              ? '收起'
                              : `展开其余 ${state.tools.length - PREVIEW_TOOLS} 个`}
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                ) : null}

                {state.status === 'error' ? (
                  <div className="mcp-result" data-state="error">
                    <div className="mcp-result-head">连接失败</div>
                    <pre className="mcp-error">{state.error}</pre>
                  </div>
                ) : null}
              </>
            )}
          </div>
        );
      })}

      {draft && !draft.id ? form(draft, true) : (
        <Button size="sm" variant="secondary" icon="plus" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
          添加服务器
        </Button>
      )}
    </div>
  );
}