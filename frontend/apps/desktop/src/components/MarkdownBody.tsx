import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { enhanceRenderedElement, markdownToHtml } from '../lib/markdown';

type Props = {
  content: string;
  className?: string;
  /** plain text mode (user messages) */
  plain?: boolean;
};

export type MarkdownBodyHandle = {
  getElement: () => HTMLDivElement | null;
};

export const MarkdownBody = forwardRef<MarkdownBodyHandle, Props>(
  function MarkdownBody({ content, className = '', plain = false }, ref) {
    const elRef = useRef<HTMLDivElement>(null);

    useImperativeHandle(ref, () => ({
      getElement: () => elRef.current,
    }));

    useEffect(() => {
      const el = elRef.current;
      if (!el) return;
      if (plain) {
        el.textContent = content;
        return;
      }
      el.innerHTML = markdownToHtml(content);
      enhanceRenderedElement(el);
    }, [content, plain]);

    return (
      <div
        ref={elRef}
        className={`md-body${plain ? ' md-plain' : ''} ${className}`.trim()}
      />
    );
  },
);
