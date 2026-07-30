import { VizSpec, parseVizSpec } from './vizSpec';

export function extractVizSpecFromMarkdown(rawContent: string): VizSpec[] {
  const specs: VizSpec[] = [];
  
  // 1. Try to find ```viz or ```plotly blocks
  const blockRegex = /```(?:viz|plotly)\n([\s\S]*?)```/g;
  let match;
  while ((match = blockRegex.exec(rawContent)) !== null) {
    try {
      specs.push(parseVizSpec(match[1].trim()));
    } catch (e) {
      // Ignore parsing errors for individual blocks
    }
  }

  // 2. Try to find Plotly.newPlot calls in HTML
  // Typical signature: Plotly.newPlot('id', [data], {layout}, {config})
  const htmlRegex = /Plotly\.newPlot\(\s*['"][^'"]+['"]\s*,\s*(\[[^]*?\])\s*,\s*(\{[^]*?\})\s*(?:,\s*(\{[^]*?\}))?\s*\)/g;
  let htmlMatch;
  while ((htmlMatch = htmlRegex.exec(rawContent)) !== null) {
    try {
      const dataStr = htmlMatch[1];
      const layoutStr = htmlMatch[2];
      const configStr = htmlMatch[3] || '{}';
      
      const data = JSON.parse(dataStr);
      const layout = JSON.parse(layoutStr);
      const config = JSON.parse(configStr);
      
      const spec: VizSpec = {
        version: 1,
        library: 'plotly',
        data,
        layout,
        config,
        meta: {
          source: 'html-extract',
          description: '从 Plotly HTML 代码片段中自动提取'
        }
      };
      
      // Pass through validation
      specs.push(parseVizSpec(JSON.stringify(spec)));
    } catch (e) {
      // Ignore parsing errors for extraction
    }
  }

  return specs;
}
