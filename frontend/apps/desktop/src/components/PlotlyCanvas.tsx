import React, { useEffect, useRef } from 'react';
import Plotly from 'plotly.js-dist-min';
import { VizSpec } from '../lib/vizSpec';

type Props = { spec: VizSpec; className?: string; containerRef: React.RefObject<HTMLDivElement | null> };

export const PlotlyCanvas: React.FC<Props> = ({ spec, className, containerRef }) => {

  const initializedRef = useRef(false);

  useEffect(() => {
    if (!containerRef.current) return;
    const ref = containerRef.current;

    const config = { responsive: true, displaylogo: false, ...spec.config };

    if (!initializedRef.current) {
      Plotly.newPlot(ref, spec.data as any, (spec.layout || {}) as any, config);
      initializedRef.current = true;
    } else {
      Plotly.react(ref, spec.data as any, (spec.layout || {}) as any, config);
    }

    const observer = new ResizeObserver(() => {
      Plotly.Plots.resize(ref);
    });
    observer.observe(ref);

    return () => {
      observer.disconnect();
    };
  }, [spec]);

  useEffect(() => {
    return () => {
      if (containerRef.current) {
        Plotly.purge(containerRef.current);
      }
    };
  }, []);

  return <div ref={containerRef} className={className} style={{ width: '100%', height: '100%' }} />;
};
