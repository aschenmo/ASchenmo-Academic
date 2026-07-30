import React, { useEffect, useRef, useState } from 'react';
import { PlotlyCanvas } from '../components/PlotlyCanvas';
import { VizInspector } from '../components/VizInspector';
import { VizSpec, parseVizSpec } from '../lib/vizSpec';
import { subscribeViz } from '../lib/vizBus';
import { load, save } from '../lib/storage';
import { showToast } from '../lib/toast';

type SpecRecord = { id: string; payload: { spec: VizSpec; source: string } };

export const VizStudioView: React.FC = () => {
  const [specs, setSpecs] = useState<SpecRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const loaded = load<SpecRecord[]>('viz_specs', []);
    if (loaded && Array.isArray(loaded)) {
      setSpecs(loaded);
      if (loaded.length > 0) setActiveId(loaded[0].id);
    }
  }, []);

  useEffect(() => {
    if (specs.length > 0) {
      save('viz_specs', specs);
    }
  }, [specs]);

  useEffect(() => {
    const unsubscribe = subscribeViz((payload) => {
      const id = Date.now().toString();
      setSpecs((prev) => {
        const newSpecs = [...prev, { id, payload }];
        return newSpecs;
      });
      setActiveId(id);
    });
    return unsubscribe;
  }, []);

  const activeSpec = specs.find((s) => s.id === activeId);

  const handleSpecChange = (newSpec: VizSpec) => {
    setSpecs((prev) => prev.map(s => s.id === activeId ? { ...s, payload: { ...s.payload, spec: newSpec } } : s));
  };

  const handleExportPNG = () => {
    if (!plotRef.current) return;
    const bounds = plotRef.current.getBoundingClientRect();
    import('plotly.js-dist-min').then((Plotly) => {
      Plotly.toImage(plotRef.current as any, { format: 'png', width: bounds.width, height: bounds.height, scale: 3.125 }).then((url: string) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = `figure_${activeId}.png`;
        a.click();
      });
    });
  };

  const handleExportSVG = () => {
    if (!plotRef.current) return;
    const bounds = plotRef.current.getBoundingClientRect();
    import('plotly.js-dist-min').then((Plotly) => {
      Plotly.toImage(plotRef.current as any, { format: 'svg', width: bounds.width, height: bounds.height }).then((url: string) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = `figure_${activeId}.svg`;
        a.click();
      });
    });
  };

  const is3D = activeSpec?.payload.spec.data.some((d: any) => ['surface', 'scatter3d', 'mesh3d'].includes(d.type));
  
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '8px', borderBottom: '1px solid var(--border-color)', display: 'flex', gap: '8px', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          {specs.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              className={s.id === activeId ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveId(s.id)}
              style={{ padding: '4px 12px' }}
            >
              图表 {idx + 1}
            </button>
          ))}
        </div>
        
        {activeSpec && (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn-secondary" onClick={handleExportPNG}>
              <i className="bi bi-download" /> 导出 PNG (300DPI)
            </button>
            <button 
              type="button" 
              className="btn-secondary" 
              onClick={handleExportSVG} 
              disabled={is3D}
              title={is3D ? '3D 图无法导出 SVG，请导出 PNG' : '导出矢量 SVG'}
            >
              <i className="bi bi-download" /> 导出 SVG
            </button>
            {activeSpec.payload.spec.meta?.description && (
              <button 
                type="button" 
                className="btn-secondary" 
                onClick={() => {
                  navigator.clipboard.writeText(activeSpec.payload.spec.meta!.description!);
                  showToast('已复制图注', 'ok');
                }}
              >
                复制图注
              </button>
            )}
          </div>
        )}
      </div>
      
      <div style={{ flex: 1, position: 'relative', display: 'flex' }}>
        {activeSpec ? (
          <>
            <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
              <PlotlyCanvas spec={activeSpec.payload.spec} containerRef={plotRef} />
            </div>
            <VizInspector spec={activeSpec.payload.spec} plotRef={plotRef} onChange={handleSpecChange} />
          </>
        ) : (
          <div style={{ padding: '32px', maxWidth: '600px', margin: '0 auto' }}>
            <h3>📊 科研图表 Viz Studio</h3>
            <p className="muted">本会话中如需绘图，请遵守：</p>
            <pre style={{ background: 'var(--bg-secondary)', padding: '16px', borderRadius: '8px', fontSize: '13px' }}>
1. 在沙箱用 matplotlib/plotly 正常分析与绘图；
2. 完成后把图表的 Plotly data 与 layout 导出为 JSON，写入
   /workspace/figures/&lt;英文小写命名&gt;.viz.json，格式：
   &#123;"version":1,"library":"plotly","data":[...],"layout":&#123;...&#125;,
    "meta":&#123;"title":"...","description":"论文图注..."&#125;&#125;
3. data 中的数组请降采样到 5 万点以内；
4. 在回复中列出你写入了哪些 .viz.json 文件。
            </pre>
            <button 
              type="button"
              className="btn-primary"
              onClick={() => {
                const text = `本会话中如需绘图，请遵守：\n1. 在沙箱用 matplotlib/plotly 正常分析与绘图；\n2. 完成后把图表的 Plotly data 与 layout 导出为 JSON，写入\n   /workspace/figures/<英文小写命名>.viz.json，格式：\n   {"version":1,"library":"plotly","data":[...],"layout":{...},\n    "meta":{"title":"...","description":"论文图注..."}}\n3. data 中的数组请降采样到 5 万点以内；\n4. 在回复中列出你写入了哪些 .viz.json 文件。`;
                navigator.clipboard.writeText(text);
                showToast('已复制提示词', 'ok');
              }}
            >
              一键复制提示词
            </button>
            <br/><br/>
            <hr style={{ borderTop: '1px solid var(--border-color)', borderBottom: 'none' }} />
            <h4 style={{ marginTop: '16px' }}>本地调试入口</h4>
            <p className="muted small">如果你有本地的 .viz.json 文件，可以直接在此粘贴 JSON 文本进行渲染调试：</p>
            <textarea id="debug-spec" style={{ width: '100%', height: '100px', marginBottom: '8px', fontFamily: 'monospace' }} placeholder="粘贴 VizSpec JSON..."></textarea>
            <button type="button" className="btn-secondary" onClick={() => {
              const text = (document.getElementById('debug-spec') as HTMLTextAreaElement).value;
              try {
                const spec = parseVizSpec(text);
                // simulate subscribe
                const id = Date.now().toString();
                setSpecs(p => [...p, { id, payload: { spec, source: 'debug' } }]);
                setActiveId(id);
              } catch (e: any) {
                showToast(e.message, 'err');
              }
            }}>
              载入调试 JSON
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
