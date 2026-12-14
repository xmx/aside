import { useEffect, useMemo, useState } from 'react';
import { listModels } from '../../shared/agent/models';
import { DEFAULT_SETTINGS } from '../../shared/storage';
import { BUILD_ID, VERSION } from '../../shared/build';
import type { ProviderId, Settings, ThemeMode, WindowWidth } from '../../shared/types';
import { WIDTH_OPTIONS } from '../../shared/window';
import { Button, Field, PasswordInput, Segmented, Slider, Spinner, Switch, TextArea, TextInput } from '../../ui/components';
import { McpServers } from './McpServers';
import { FilesPage } from './FilesPage';
import { Icon } from '../../ui/Icon';
import { Picker } from '../../ui/Picker';

const ACCENTS = ['#5e6ad2', '#8b5cf6', '#0ea5e9', '#0d9488', '#f97316', '#ef4444'];

export type SettingsPage = 'appearance' | 'model' | 'mcp' | 'files' | 'data';

const PAGES: Array<{ value: SettingsPage; label: string }> = [
  { value: 'appearance', label: '外观' },
  { value: 'model', label: '模型' },
  { value: 'mcp', label: 'MCP' },
  { value: 'files', label: '文件' },
  { value: 'data', label: '数据' },
];

const PROVIDERS: Array<{ value: ProviderId; label: string }> = [
  { value: 'openai', label: 'Chat Completions' },
  { value: 'responses', label: 'Responses' },
];

interface SettingsViewProps {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClearAll: () => Promise<void> | void;
  /** Controlled by App so other surfaces can open a specific tab. */
  page: SettingsPage;
  onPageChange: (page: SettingsPage) => void;
  /** True when there is at least one saved conversation to delete. */
  hasSessions?: boolean;
  /** True when the running service worker predates this panel build. */
  workerStale?: boolean;
}

export function SettingsView({
  settings,
  onChange,
  onClearAll,
  page,
  onPageChange,
  hasSessions = false,
  workerStale = false,
}: SettingsViewProps) {
  // Text fields edit a local draft and commit on blur, so typing stays instant
  // while the storage round-trip happens in the background.
  const [draft, setDraft] = useState(settings);
  useEffect(() => setDraft(settings), [settings]);

  // Destructive action: confirm, show progress, then confirm the result.
  const [clearStep, setClearStep] = useState<'idle' | 'confirm' | 'working' | 'done'>('idle');

  // Settings are split into pages: the panel is too narrow for one long form.
  // The page lives in App so other surfaces can jump straight to a tab.

  const runClear = async () => {
    setClearStep('working');
    try {
      await onClearAll();
      setClearStep('done');
    } catch {
      setClearStep('idle');
    }
  };

  // Model picker: filled from `GET {baseUrl}/models`, cleared whenever the
  // endpoint changes because the list belongs to that endpoint.
  const [modelList, setModelList] = useState<string[] | null>(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [manualModel, setManualModel] = useState(true);

  const local = (patch: Partial<Settings>) => setDraft((prev) => ({ ...prev, ...patch }));
  const commit = (patch: Partial<Settings>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (patch.provider !== undefined || patch.baseUrl !== undefined) {
      setModelList(null);
      setModelError(null);
      setManualModel(true);
    }
    onChange(patch);
  };

  const fetchModels = async () => {
    const baseUrl = draft.baseUrl.trim();
    if (!baseUrl) {
      setModelError('先填写 Base URL');
      return;
    }
    setModelLoading(true);
    setModelError(null);
    try {
      // Fetched from the panel itself: `GET {baseUrl}/models` is a plain JSON
      // GET, and this keeps working even if the worker is running an older build.
      const ids = await listModels({ baseUrl, apiKey: draft.apiKey });
      setModelList(ids);
      setManualModel(false);
      // Keep the current value: `Select` renders it as an extra option when
      // the endpoint no longer lists it.
    } catch (error) {
      setModelError(error instanceof Error ? error.message : String(error));
    } finally {
      setModelLoading(false);
    }
  };

  const currentModel = draft.model.trim();
  const usingPicker = modelList !== null && !manualModel;
  const modelOptions = useMemo(() => {
    if (!modelList) return [];
    const items = modelList.map((id) => ({ value: id, label: id }));
    // The stored model may be gone from the endpoint; keep it selectable so a
    // working config is never silently swapped for a different model.
    if (currentModel && !modelList.includes(currentModel)) {
      items.unshift({ value: currentModel, label: `${currentModel}（不在列表中）` });
    }
    return items;
  }, [modelList, currentModel]);

  return (
    <div className="settings">
      {workerStale ? (
        <div className="settings-notice" role="status">
          <Icon name="refresh" size={12} />
          <span>后台脚本还是旧版本：到扩展管理页点「重新加载」Aside 后再试</span>
        </div>
      ) : null}

      <div className="settings-nav">
        <Segmented<SettingsPage>
          value={page}
          label="设置分类"
          options={PAGES}
          onChange={onPageChange}
        />
      </div>

      <div className="settings-body">
        <section className="settings-section" data-page="appearance" hidden={page !== 'appearance'}>
          <h2 className="settings-title">外观</h2>
          <div className="settings-card">
          <div className="row">
            <div className="row-text">
              <div className="row-label">主题</div>
              <div className="row-desc">默认跟随浏览器与系统的明暗配色。</div>
            </div>
            <Segmented<ThemeMode>
              value={settings.themeMode}
              label="主题"
              options={[
                { value: 'system', label: '跟随' },
                { value: 'light', label: '浅色' },
                { value: 'dark', label: '深色' },
              ]}
              onChange={(mode) => commit({ themeMode: mode })}
            />
          </div>

          <div className="row">
            <div className="row-text">
              <div className="row-label">窗口宽度</div>
              <div className="row-desc">切换后当前窗口立即变宽或变窄。</div>
            </div>
            <Segmented<WindowWidth>
              value={settings.widthMode}
              label="窗口宽度"
              options={WIDTH_OPTIONS}
              onChange={(mode) => commit({ widthMode: mode })}
            />
          </div>

          <div className="row">
            <div className="row-text">
              <div className="row-label">界面透明度</div>
              <div className="row-desc">调低后面板半透明，透出背景里的强调色光晕。</div>
            </div>
            <Slider
              value={settings.glassAlpha}
              min={50}
              max={100}
              label="界面透明度"
              suffix="%"
              onChange={(value) => commit({ glassAlpha: value })}
            />
          </div>

          <div className="row">
            <div className="row-text">
              <div className="row-label">背景模糊</div>
              <div className="row-desc">毛玻璃强度，0 为关闭；只作用于窗口内部。</div>
            </div>
            <Slider
              value={settings.glassBlur}
              min={0}
              max={24}
              label="背景模糊"
              suffix="px"
              onChange={(value) => commit({ glassBlur: value })}
            />
          </div>

          <div className="row">
            <div className="row-text">
              <div className="row-label">强调色</div>
              <div className="row-desc">用于按钮、选中态与品牌标识。</div>
            </div>
            <div className="swatches">
              {ACCENTS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className="swatch"
                  data-active={settings.accent.toLowerCase() === color}
                  style={{ background: color }}
                  onClick={() => commit({ accent: color })}
                  aria-label={`使用强调色 ${color}`}
                />
              ))}
              <label className="swatch swatch-custom" title="自定义强调色">
                <input
                  type="color"
                  value={draft.accent}
                  onChange={(event) => commit({ accent: event.target.value })}
                  aria-label="自定义强调色"
                />
              </label>
            </div>
          </div>

          <div className="row">
            <div className="row-text">
              <div className="row-label">页面悬浮入口</div>
              <div className="row-desc">在网页右下角显示 Aside 快捷按钮。</div>
            </div>
            <Switch
              checked={settings.showLauncher}
              onChange={(value) => commit({ showLauncher: value })}
              label="页面悬浮入口"
            />
          </div>

          <div className="row">
            <div className="row-text">
              <div className="row-label">右键菜单</div>
              <div className="row-desc">在网页右键菜单里加一项「总结此页面」。</div>
            </div>
            <Switch
              checked={settings.contextMenu}
              onChange={(value) => commit({ contextMenu: value })}
              label="右键菜单"
            />
          </div>
        </div>
      </section>

      <section className="settings-section" data-page="model" hidden={page !== 'model'}>
        <h2 className="settings-title">模型</h2>
        <div className="settings-card settings-form">
          <Field label="提供方" htmlFor="provider">
            <Picker
              id="provider"
              label="提供方"
              value={settings.provider}
              options={PROVIDERS}
              onChange={(next) => commit({ provider: next as ProviderId })}
            />
          </Field>

          <Field
            label="Base URL"
            hint={settings.provider === 'responses' ? '请求 /responses' : '请求 /chat/completions'}
            htmlFor="baseUrl"
          >
            <TextInput
              id="baseUrl"
              value={draft.baseUrl}
              spellCheck={false}
              placeholder="https://api.openai.com/v1"
              onChange={(event) => local({ baseUrl: event.target.value })}
              onBlur={() => commit({ baseUrl: draft.baseUrl })}
            />
          </Field>

          <Field label="API Key" hint="只保存在本机" htmlFor="apiKey">
            <PasswordInput
              id="apiKey"
              value={draft.apiKey}
              spellCheck={false}
              placeholder="sk-..."
              onChange={(event) => local({ apiKey: event.target.value })}
              onBlur={() => commit({ apiKey: draft.apiKey })}
            />
          </Field>

          <Field
            label="模型"
            hint={
              modelLoading
                ? '正在读取…'
                : modelList
                  ? `${modelList.length} 个可用`
                  : undefined
            }
            htmlFor="model"
          >
            <div className="field-row">
              {usingPicker ? (
                <Picker
                  id="model"
                  label="模型"
                  value={currentModel}
                  placeholder="选择模型"
                  searchable
                  options={modelOptions}
                  onChange={(next) => commit({ model: next })}
                  emptyText="没有匹配的模型"
                />
              ) : (
                <TextInput
                  id="model"
                  value={draft.model}
                  spellCheck={false}
                  placeholder="gpt-4o-mini"
                  onChange={(event) => local({ model: event.target.value })}
                  onBlur={() => commit({ model: draft.model })}
                />
              )}

              <Button
                size="sm"
                variant="secondary"
                className="model-fetch"
                onClick={() => void fetchModels()}
                disabled={modelLoading || !draft.baseUrl.trim()}
                title={modelLoading ? '正在读取模型列表' : '从 /models 读取模型列表'}
                aria-label="获取模型列表"
              >
                {modelLoading ? <Spinner size={12} /> : <Icon name="refresh" size={13} />}
              </Button>
            </div>

            <div className="field-foot">
              {modelError ? (
                <span className="field-error">{modelError}</span>
              ) : modelList ? (
                <button
                  type="button"
                  className="field-link"
                  onClick={() => setManualModel((value) => !value)}
                >
                  {manualModel ? '从列表中选择' : '手动输入模型名'}
                </button>
              ) : (
                <span className="field-note">可直接输入，或从接口读取列表</span>
              )}
            </div>
          </Field>

          <Field label="图片输入" hint={settings.supportsVision ? '已开启' : '已关闭'}>
            <div className="field-inline">
              <span className="field-note">关闭后隐藏附图入口；模型不支持视觉时请关掉</span>
              <Switch
                checked={settings.supportsVision}
                onChange={(value) => commit({ supportsVision: value })}
                label="支持图片输入"
              />
            </div>
          </Field>

          <Field
            label="系统提示词"
            hint={
              <button
                type="button"
                className="field-link"
                onClick={() => {
                  local({ systemPrompt: DEFAULT_SETTINGS.systemPrompt });
                  commit({ systemPrompt: DEFAULT_SETTINGS.systemPrompt });
                }}
              >
                恢复默认
              </button>
            }
            htmlFor="systemPrompt"
          >
            <TextArea
              id="systemPrompt"
              rows={4}
              value={draft.systemPrompt}
              onChange={(event) => local({ systemPrompt: event.target.value })}
              onBlur={() => commit({ systemPrompt: draft.systemPrompt })}
            />
          </Field>
        </div>
      </section>

      <section className="settings-section" data-page="mcp" hidden={page !== 'mcp'}>
        <h2 className="settings-title">MCP 服务器</h2>
        <p className="settings-hint">连接后可以查看服务器提供的工具，模型会按需调用它们。</p>
        <div className="settings-card">
          <div className="mcp-wrap">
            <McpServers
              servers={settings.mcpServers}
              onChange={(servers) => commit({ mcpServers: servers })}
            />
          </div>
        </div>
      </section>

      <section className="settings-section" data-page="files" hidden={page !== 'files'}>
        <h2 className="settings-title">文件</h2>
        <p className="settings-hint">生成的页面、截图和导出的数据都存在本机，可以打开、下载或删除。</p>
        <div className="settings-card">
          <div className="files-wrap">
            <FilesPage />
          </div>
        </div>
      </section>

      <section className="settings-section" data-page="data" hidden={page !== 'data'}>
        <h2 className="settings-title">数据</h2>
        <div className="settings-card">
          <div className="row">
            <div className="row-text">
              <div className="row-label">清除全部对话</div>
              <div className="row-desc" data-state={clearStep}>
                {clearStep === 'working'
                  ? '正在删除…'
                  : clearStep === 'done'
                    ? '已清除全部对话'
                    : clearStep === 'confirm'
                      ? '将删除本机保存的全部会话，无法恢复。'
                      : '删除本机保存的全部会话记录，无法恢复。'}
              </div>
            </div>

            <div className="row-actions">
              {clearStep === 'confirm' ? (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setClearStep('idle')}>
                    取消
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => void runClear()}>
                    确认清除
                  </Button>
                </>
              ) : (
                <Button
                  variant="danger"
                  size="sm"
                  icon={clearStep === 'working' ? undefined : 'trash'}
                  disabled={!hasSessions || clearStep !== 'idle'}
                  onClick={() => setClearStep('confirm')}
                >
                  {clearStep === 'working' ? (
                    <Spinner size={12} />
                  ) : !hasSessions ? (
                    '已清空'
                  ) : clearStep === 'done' ? (
                    '已清除'
                  ) : (
                    '清除'
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>
      </section>

        <p className="settings-footnote">
          <Icon name="sparkle" size={11} /> Aside 旁白 v{VERSION} · {BUILD_ID}
        </p>
      </div>
    </div>
  );
}