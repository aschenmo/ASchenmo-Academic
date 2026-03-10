/**
 * mdExtensions.ts — Tiptap extension configurations for academic Markdown editing.
 *
 * Provides KaTeX math rendering and Mermaid diagram support via
 * custom node extensions. Mermaid is lazy-loaded on first use.
 */

import { Node, mergeAttributes } from '@tiptap/core';

/**
 * MathBlock extension — renders $$...$$ blocks as KaTeX.
 * Uses a NodeView approach: stores raw LaTeX in the node,
 * renders via KaTeX in the DOM.
 */
export const MathBlock = Node.create({
    name: 'mathBlock',
    group: 'block',
    atom: true,

    addAttributes() {
        return {
            latex: { default: '' },
        };
    },

    parseHTML() {
        return [{ tag: 'div[data-math-block]' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['div', mergeAttributes(HTMLAttributes, {
            'data-math-block': '',
            class: 'math-block-container',
        }), 0];
    },
});

/**
 * MathInline extension — renders $...$ inline math.
 */
export const MathInline = Node.create({
    name: 'mathInline',
    group: 'inline',
    inline: true,
    atom: true,

    addAttributes() {
        return {
            latex: { default: '' },
        };
    },

    parseHTML() {
        return [{ tag: 'span[data-math-inline]' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['span', mergeAttributes(HTMLAttributes, {
            'data-math-inline': '',
            class: 'math-inline-container',
        }), 0];
    },
});

/**
 * Render a LaTeX string to HTML using KaTeX (lazy loaded).
 */
let katexModule: typeof import('katex') | null = null;

export async function renderLatex(latex: string, displayMode = false): Promise<string> {
    if (!katexModule) {
        katexModule = await import('katex');
    }
    try {
        return katexModule.default.renderToString(latex, {
            displayMode,
            throwOnError: false,
            trust: true,
        });
    } catch {
        return `<span class="math-error">${latex}</span>`;
    }
}

/**
 * Render a Mermaid diagram string to SVG (lazy loaded).
 */
let mermaidModule: any = null;
let mermaidInitialized = false;

export async function renderMermaid(code: string, containerId: string): Promise<string> {
    if (!mermaidModule) {
        const mod = await import('mermaid');
        mermaidModule = mod.default;
    }
    if (!mermaidInitialized) {
        mermaidModule.initialize({
            startOnLoad: false,
            theme: 'dark',
            securityLevel: 'loose',
        });
        mermaidInitialized = true;
    }
    try {
        const { svg } = await mermaidModule.render(containerId, code);
        return svg;
    } catch {
        return `<pre class="mermaid-error">${code}</pre>`;
    }
}
