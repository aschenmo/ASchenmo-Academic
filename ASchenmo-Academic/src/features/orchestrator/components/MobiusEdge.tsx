import { memo } from 'react';
import type { EdgeProps } from '@xyflow/react';

function MobiusEdge({
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    markerEnd,
    selected,
}: EdgeProps) {
    const dx = targetX - sourceX;
    const dy = targetY - sourceY;
    // Stronger S-curve: two opposite horizontal pulls.
    const bend = Math.max(90, Math.min(260, Math.abs(dx) * 0.42 + Math.abs(dy) * 0.38));
    const c1x = sourceX + bend;
    const c1y = sourceY + dy * 0.18;
    const c2x = targetX - bend;
    const c2y = targetY - dy * 0.18;
    const edgePath = `M ${sourceX},${sourceY} C ${c1x},${c1y} ${c2x},${c2y} ${targetX},${targetY}`;
    const gradientId = `mobius-gradient-${id}`;
    const glowId = `mobius-glow-${id}`;
    const travelDuration = selected ? '2.5s' : '3.5s';

    // Elegant neon tech palette: Sky Blue -> Light Purple -> Soft Pink
    const color1 = '#38bdf8'; // Sky Blue
    const color2 = '#c084fc'; // Light Purple
    const color3 = '#fb7185'; // Soft Pink

    return (
        <g>
            <defs>
                <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor={color1}>
                        <animate
                            attributeName="stop-color"
                            values={`${color1};${color2};${color3};${color1}`}
                            dur="6s"
                            repeatCount="indefinite"
                        />
                    </stop>
                    <stop offset="50%" stopColor={color2}>
                        <animate
                            attributeName="stop-color"
                            values={`${color2};${color3};${color1};${color2}`}
                            dur="6s"
                            repeatCount="indefinite"
                        />
                    </stop>
                    <stop offset="100%" stopColor={color3}>
                        <animate
                            attributeName="stop-color"
                            values={`${color3};${color1};${color2};${color3}`}
                            dur="6s"
                            repeatCount="indefinite"
                        />
                    </stop>
                    <animateTransform
                        attributeName="gradientTransform"
                        type="translate"
                        from="-1 0"
                        to="1 0"
                        dur="3s"
                        repeatCount="indefinite"
                    />
                </linearGradient>
                <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
                    <feGaussianBlur stdDeviation={selected ? 2.5 : 1.8} result="blur" />
                    <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                    </feMerge>
                </filter>
            </defs>

            {/* Base track line */}
            <path
                d={edgePath}
                fill="none"
                stroke="#94a3b8"
                strokeOpacity={selected ? 0.3 : 0.15}
                strokeWidth={selected ? 4 : 3}
                style={{ pointerEvents: 'none' }}
            />
            {/* Glowing dashed flowing line */}
            <path
                d={edgePath}
                fill="none"
                stroke={`url(#${gradientId})`}
                strokeWidth={selected ? 2.5 : 2}
                strokeLinecap="round"
                markerEnd={markerEnd}
                filter={`url(#${glowId})`}
                strokeDasharray="8 6"
            >
                {/* 14 * 2 = 28 for smooth looping */}
                <animate attributeName="stroke-dashoffset" values="0;-28" dur="1.5s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.7;1;0.7" dur="2s" repeatCount="indefinite" />
            </path>

            {/* Flowing particles */}
            <circle r={selected ? 3.0 : 2.5} fill={color2} opacity="0.9" filter={`url(#${glowId})`} style={{ pointerEvents: 'none' }}>
                <animateMotion dur={travelDuration} path={edgePath} repeatCount="indefinite" />
            </circle>
            <circle r={selected ? 2.5 : 2.0} fill={color3} opacity="0.8" filter={`url(#${glowId})`} style={{ pointerEvents: 'none' }}>
                <animateMotion dur={travelDuration} begin="0.8s" path={edgePath} repeatCount="indefinite" />
            </circle>
            <circle r={selected ? 2.0 : 1.5} fill={color1} opacity="0.7" filter={`url(#${glowId})`} style={{ pointerEvents: 'none' }}>
                <animateMotion dur={travelDuration} begin="1.6s" path={edgePath} repeatCount="indefinite" />
            </circle>

            <path
                d={edgePath}
                fill="none"
                stroke="transparent"
                strokeWidth={18}
                className="react-flow__edge-interaction"
            />
        </g>
    );
}

export default memo(MobiusEdge);
