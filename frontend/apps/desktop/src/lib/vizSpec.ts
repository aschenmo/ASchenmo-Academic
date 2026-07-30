/** VIZ-1: VizSpec —— agent 与 Viz Studio 之间的唯一图表交换格式（声明式，无可执行代码） */
export interface VizSpec {
  version: 1;
  library: 'plotly';
  /** Plotly traces，对应 Plotly.newPlot 的 data 参数 */
  data: Array<Record<string, unknown>>;
  /** Plotly layout，对应 layout 参数 */
  layout?: Record<string, unknown>;
  /** Plotly config（可选；displaylogo 等） */
  config?: Record<string, unknown>;
  meta?: {
    title?: string;
    source?: string;       // 产生它的会话/任务标识
    createdAt?: string;    // ISO 时间
    description?: string;  // 图注（论文 caption）
  };
}

/** 尺寸守卫：spec JSON 序列化后超过 10MB 拒绝渲染（数十万点会卡死渲染线程） */
export const VIZ_SPEC_MAX_BYTES = 10 * 1024 * 1024;

export function parseVizSpec(jsonText: string): VizSpec {
  if (jsonText.length > VIZ_SPEC_MAX_BYTES) {
    throw new Error('数据过大，请让 agent 降采样');
  }
  let spec: any;
  try {
    spec = JSON.parse(jsonText);
  } catch (e) {
    throw new Error('不是合法 JSON');
  }
  
  if (spec.version !== 1 || spec.library !== 'plotly' || !Array.isArray(spec.data) || spec.data.length === 0) {
    throw new Error('非法的 VizSpec 格式');
  }
  return spec as VizSpec;
}
