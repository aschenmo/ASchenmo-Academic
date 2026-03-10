/**
 * Converts a raw SVG string into a Draw.io compatible mxGraph XML.
 * This allows the SVG to be injected into the editor via postMessage.
 */
export const svgToDrawioXml = (svgContent: string): string => {
    // Encode the SVG as base64
    const base64Svg = btoa(unescape(encodeURIComponent(svgContent)));
    const dataUri = `data:image/svg+xml;base64,${base64Svg}`;

    // Create a minimal mxGraph XML structure
    // We use shape=image to ensure it's rendered correctly as a vector object
    const xml = `
<mxGraphModel>
  <root>
    <mxCell id="0"/>
    <mxCell id="1" parent="0"/>
    <mxCell id="2" value="" style="shape=image;verticalLabelPosition=bottom;verticalAlign=top;imageAspect=0;aspect=fixed;image=${dataUri};" vertex="1" parent="1">
      <mxGeometry width="120" height="120" as="geometry"/>
    </mxCell>
  </root>
</mxGraphModel>
  `.trim();

    return xml;
};

/**
 * Encodes the XML for the Draw.io postMessage protocol.
 */
export const encodeDrawioAction = (action: string, data: any) => {
    return JSON.stringify({
        action,
        ...data,
    });
};
