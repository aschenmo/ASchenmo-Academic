import React, { useEffect, useRef, useState } from 'react';
import Plotly from 'plotly.js-dist-min';
import { VizSpec } from '../lib/vizSpec';

type Props = {
  spec: VizSpec;
  plotRef: React.RefObject<HTMLDivElement | null>;
  onChange: (spec: VizSpec) => void;
};

export const VizInspector: React.FC<Props> = ({ spec, plotRef, onChange }) => {
  const is3D = spec.data.some((d: any) => ['surface', 'scatter3d', 'mesh3d'].includes(d.type));
  
  // Local states
  const [lineWidth, setLineWidth] = useState<number>(1);
  const [title, setTitle] = useState<string>('');
  const [xAxis, setXAxis] = useState<string>('');
  const [yAxis, setYAxis] = useState<string>('');
  const [fontFamily, setFontFamily] = useState<string>('Inter');
  const [colorScale, setColorScale] = useState<string>('Viridis');

  // Sync from spec when active spec changes
  useEffect(() => {
    const d0 = spec.data[0] || {};
    setLineWidth((d0.line as any)?.width ?? 1);
    setColorScale((d0.marker as any)?.colorscale || d0.colorscale || 'Viridis');

    const l = spec.layout || {};
    setTitle((l.title as any)?.text || (typeof l.title === 'string' ? l.title : ''));
    setXAxis((l.xaxis as any)?.title?.text || (typeof (l.xaxis as any)?.title === 'string' ? (l.xaxis as any).title : ''));
    setYAxis((l.yaxis as any)?.title?.text || (typeof (l.yaxis as any)?.title === 'string' ? (l.yaxis as any).title : ''));
    setFontFamily((l.font as any)?.family || 'Inter');
  }, [spec]);

  const rafRef = useRef<number | null>(null);

  const updateRestyle = (update: any, commit: boolean) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      if (plotRef.current) {
        Plotly.restyle(plotRef.current, update);
      }
      if (commit) {
        const newSpec = JSON.parse(JSON.stringify(spec)) as VizSpec;
        newSpec.data.forEach((d: any) => {
          for (const k in update) {
            const parts = k.split('.');
            let target = d;
            for (let i = 0; i < parts.length - 1; i++) {
              if (!target[parts[i]]) target[parts[i]] = {};
              target = target[parts[i]];
            }
            target[parts[parts.length - 1]] = update[k];
          }
        });
        onChange(newSpec);
      }
    });
  };

  const updateRelayout = (update: any, commit: boolean) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      if (plotRef.current) {
        Plotly.relayout(plotRef.current, update);
      }
      if (commit) {
        const newSpec = JSON.parse(JSON.stringify(spec)) as VizSpec;
        if (!newSpec.layout) newSpec.layout = {};
        for (const k in update) {
          const parts = k.split('.');
          let target: any = newSpec.layout;
          for (let i = 0; i < parts.length - 1; i++) {
            if (!target[parts[i]]) target[parts[i]] = {};
            target = target[parts[i]];
          }
          target[parts[parts.length - 1]] = update[k];
        }
        onChange(newSpec);
      }
    });
  };

  return (
    <div className="viz-inspector" style={{ width: '280px', borderLeft: '1px solid var(--border-color)', padding: '16px', overflowY: 'auto' }}>
      <h4 style={{ margin: '0 0 16px 0' }}>属性面板</h4>
      
      <div style={{ marginBottom: '16px' }}>
        <label className="small muted" style={{ display: 'block', marginBottom: '4px' }}>标题</label>
        <input 
          type="text" 
          className="form-input" 
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            updateRelayout({ 'title.text': e.target.value }, false);
          }}
          onBlur={(e) => updateRelayout({ 'title.text': e.target.value }, true)}
        />
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label className="small muted" style={{ display: 'block', marginBottom: '4px' }}>X 轴标签</label>
        <input 
          type="text" 
          className="form-input" 
          value={xAxis}
          onChange={(e) => {
            setXAxis(e.target.value);
            updateRelayout({ 'xaxis.title.text': e.target.value }, false);
          }}
          onBlur={(e) => updateRelayout({ 'xaxis.title.text': e.target.value }, true)}
        />
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label className="small muted" style={{ display: 'block', marginBottom: '4px' }}>Y 轴标签</label>
        <input 
          type="text" 
          className="form-input" 
          value={yAxis}
          onChange={(e) => {
            setYAxis(e.target.value);
            updateRelayout({ 'yaxis.title.text': e.target.value }, false);
          }}
          onBlur={(e) => updateRelayout({ 'yaxis.title.text': e.target.value }, true)}
        />
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label className="small muted" style={{ display: 'block', marginBottom: '4px' }}>线宽 ({lineWidth})</label>
        <input 
          type="range" 
          min="0.5" max="8" step="0.5" 
          value={lineWidth}
          style={{ width: '100%' }}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            setLineWidth(val);
            updateRestyle({ 'line.width': val }, false);
          }}
          onMouseUp={(e) => {
            const val = parseFloat((e.target as HTMLInputElement).value);
            updateRestyle({ 'line.width': val }, true);
          }}
        />
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label className="small muted" style={{ display: 'block', marginBottom: '4px' }}>调色盘</label>
        <select 
          className="form-input" 
          value={colorScale}
          onChange={(e) => {
            setColorScale(e.target.value);
            const hasMarker = spec.data.some((d: any) => d.marker && typeof d.marker === 'object');
            if (hasMarker) {
              updateRestyle({ 'marker.colorscale': e.target.value }, true);
            } else {
              updateRestyle({ 'colorscale': e.target.value }, true);
            }
          }}
        >
          <option value="Viridis">Viridis</option>
          <option value="Plasma">Plasma</option>
          <option value="Blues">Academic Blue (Blues)</option>
          <option value="Reds">Reds</option>
          <option value="Greens">Greens</option>
        </select>
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label className="small muted" style={{ display: 'block', marginBottom: '4px' }}>字体</label>
        <select 
          className="form-input" 
          value={fontFamily}
          onChange={(e) => {
            setFontFamily(e.target.value);
            updateRelayout({ 'font.family': e.target.value }, true);
          }}
        >
          <option value="Inter">Inter</option>
          <option value="Times New Roman">Times New Roman</option>
          <option value="Arial">Arial</option>
        </select>
      </div>

      {is3D && (
        <div style={{ marginBottom: '16px', padding: '8px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
          <label className="small muted" style={{ display: 'block', marginBottom: '4px' }}>3D 视角控制</label>
          <div style={{ fontSize: '12px', color: 'var(--text-muted, #666)' }}>
            鼠标在图表中拖动即可旋转视角。可以在此控制面板调整其他 2D 属性。
          </div>
        </div>
      )}
    </div>
  );
};
