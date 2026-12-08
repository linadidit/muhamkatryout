import React, { useMemo } from 'react';
import { sanitizeHtmlFragment } from '../lib/sanitizeHtml';

interface RichContentProps {
  html?: string;
  fallbackText: string;
  variant?: 'stem' | 'inline' | 'compact';
  className?: string;
}

function renderDomNode(
  node: ChildNode,
  key: string,
  variant: 'stem' | 'inline' | 'compact'
): React.ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const children = Array.from(el.childNodes).map((child, idx) =>
    renderDomNode(child, `${key}-${idx}`, variant)
  );

  switch (tag) {
    case 'br':
      return <br key={key} />;
    case 'strong':
    case 'b':
      return (
        <strong key={key} className="font-bold">
          {children}
        </strong>
      );
    case 'em':
    case 'i':
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case 'u':
      return (
        <u key={key} className="underline underline-offset-2">
          {children}
        </u>
      );
    case 's':
      return <s key={key}>{children}</s>;
    case 'sup':
      return (
        <sup key={key} className="text-[0.75em] align-super">
          {children}
        </sup>
      );
    case 'sub':
      return (
        <sub key={key} className="text-[0.75em] align-sub">
          {children}
        </sub>
      );
    case 'img': {
      const src = el.getAttribute('src') || '';
      const alt = el.getAttribute('alt') || 'Gambar soal';
      if (!src) return null;
      return (
        <img
          key={key}
          src={src}
          alt={alt}
          className={
            variant === 'inline'
              ? 'my-1 inline-block max-h-36 max-w-full rounded-lg border border-slate-200 bg-white object-contain align-middle'
              : 'my-3 block max-h-80 max-w-full rounded-xl border border-slate-200 bg-white object-contain'
          }
        />
      );
    }
    case 'p':
    case 'div':
      if (variant === 'inline') {
        return (
          <span key={key} className="block">
            {children}
          </span>
        );
      }
      return (
        <p
          key={key}
          className={
            variant === 'compact'
              ? 'mb-2 last:mb-0 leading-relaxed'
              : 'mb-3 last:mb-0 leading-relaxed'
          }
        >
          {children}
        </p>
      );
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
      return (
        <p key={key} className="mb-2 font-bold text-slate-900 last:mb-0">
          {children}
        </p>
      );
    case 'blockquote':
      return (
        <blockquote
          key={key}
          className="my-2.5 border-l-4 border-sky-300 bg-sky-50/50 px-3.5 py-2 text-slate-800"
        >
          {children}
        </blockquote>
      );
    case 'ul':
      return (
        <ul key={key} className="my-2 list-disc space-y-1 pl-6">
          {children}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} className="my-2 list-decimal space-y-1 pl-6">
          {children}
        </ol>
      );
    case 'li':
      return <li key={key}>{children}</li>;
    case 'table':
      return (
        <div
          key={key}
          className="my-3.5 overflow-x-auto rounded-xl border border-slate-300 bg-white"
        >
          <table className="w-full min-w-[320px] border-collapse text-left text-sm sm:text-base">
            {children}
          </table>
        </div>
      );
    case 'thead':
      return (
        <thead key={key} className="bg-sky-50/90 text-slate-900">
          {children}
        </thead>
      );
    case 'tbody':
      return (
        <tbody key={key} className="divide-y divide-slate-200 bg-white">
          {children}
        </tbody>
      );
    case 'tfoot':
      return (
        <tfoot key={key} className="border-t border-slate-300 bg-slate-50">
          {children}
        </tfoot>
      );
    case 'tr':
      return (
        <tr key={key} className="divide-x divide-slate-200">
          {children}
        </tr>
      );
    case 'th': {
      const colSpan = Number(el.getAttribute('colspan')) || undefined;
      const rowSpan = Number(el.getAttribute('rowspan')) || undefined;
      return (
        <th
          key={key}
          colSpan={colSpan}
          rowSpan={rowSpan}
          className="border-b border-slate-300 bg-sky-50/90 px-3.5 py-2.5 font-bold text-slate-900"
        >
          {children}
        </th>
      );
    }
    case 'td': {
      const colSpan = Number(el.getAttribute('colspan')) || undefined;
      const rowSpan = Number(el.getAttribute('rowspan')) || undefined;
      return (
        <td
          key={key}
          colSpan={colSpan}
          rowSpan={rowSpan}
          className="px-3.5 py-2.5 align-top font-normal text-slate-800"
        >
          {children}
        </td>
      );
    }
    case 'span':
      return <span key={key}>{children}</span>;
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

export function RichContent({
  html,
  fallbackText,
  variant = 'stem',
  className = '',
}: RichContentProps) {
  const renderedNodes = useMemo(() => {
    if (!html || typeof DOMParser === 'undefined') return null;
    const clean = sanitizeHtmlFragment(html);
    if (!clean) return null;
    const parser = new DOMParser();
    const doc = parser.parseFromString(clean, 'text/html');
    const nodes = Array.from(doc.body.childNodes);
    if (nodes.length === 0) return null;

    // Make first row look like table header if mammoth emitted <table><tbody><tr> without <thead>
    return nodes.map((node, idx) => {
      if (
        node.nodeType === Node.ELEMENT_NODE &&
        (node as HTMLElement).tagName.toLowerCase() === 'table'
      ) {
        const tableEl = node as HTMLElement;
        if (!tableEl.querySelector('thead')) {
          const firstRow = tableEl.querySelector('tr');
          if (firstRow) {
            const cells = Array.from(firstRow.children);
            const hasTh = cells.some((c) => c.tagName.toLowerCase() === 'th');
            if (!hasTh && cells.length > 0) {
              cells.forEach((td) => {
                const th = doc.createElement('th');
                if (td.hasAttribute('colspan')) {
                  th.setAttribute('colspan', td.getAttribute('colspan') || '');
                }
                if (td.hasAttribute('rowspan')) {
                  th.setAttribute('rowspan', td.getAttribute('rowspan') || '');
                }
                th.innerHTML = td.innerHTML;
                firstRow.replaceChild(th, td);
              });
            }
          }
        }
      }
      return renderDomNode(node, `rc-${idx}`, variant);
    });
  }, [html, variant]);

  if (!renderedNodes) {
    if (variant === 'inline') {
      return <span className={className}>{fallbackText}</span>;
    }
    return (
      <div className={`whitespace-pre-line ${className}`}>{fallbackText}</div>
    );
  }

  if (variant === 'inline') {
    return <span className={className}>{renderedNodes}</span>;
  }

  return <div className={className}>{renderedNodes}</div>;
}
