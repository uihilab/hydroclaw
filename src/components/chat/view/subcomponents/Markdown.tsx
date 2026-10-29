import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { useTranslation } from 'react-i18next';
import { normalizeInlineCodeFences } from '../../utils/chatFormatting';

type MarkdownProps = {
  children: React.ReactNode;
  className?: string;
  onFileOpen?: (filePath: string) => void;
};

type CodeBlockProps = {
  node?: any;
  inline?: boolean;
  className?: string;
  children?: React.ReactNode;
};

const CodeBlock = ({ node, inline, className, children, ...props }: CodeBlockProps) => {
  const { t } = useTranslation('chat');
  const [copied, setCopied] = useState(false);
  const raw = Array.isArray(children) ? children.join('') : String(children ?? '');
  const looksMultiline = /[\r\n]/.test(raw);
  const inlineDetected = inline || (node && node.type === 'inlineCode');
  const shouldInline = inlineDetected || !looksMultiline;

  if (shouldInline) {
    return (
      <code
        className={`font-mono text-[0.88em] px-1 py-px rounded-sm bg-muted text-foreground whitespace-pre-wrap break-words ${
          className || ''
        }`}
        {...props}
      >
        {children}
      </code>
    );
  }

  const match = /language-(\w+)/.exec(className || '');
  const language = match ? match[1] : 'text';
  const textToCopy = raw;

  const handleCopy = () => {
    const doSet = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    };
    try {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(textToCopy).then(doSet).catch(() => {
          const ta = document.createElement('textarea');
          ta.value = textToCopy;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try {
            document.execCommand('copy');
          } catch {}
          document.body.removeChild(ta);
          doSet();
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {}
        document.body.removeChild(ta);
        doSet();
      }
    } catch {}
  };

  return (
    <div className="relative group my-2">
      {language && language !== 'text' && (
        <div className="absolute top-1.5 left-3 z-10 text-[10px] tracking-wide text-gray-400 font-medium uppercase">{language}</div>
      )}

      <button
        type="button"
        onClick={handleCopy}
        className="absolute top-2 right-2 z-10 opacity-0 group-hover:opacity-100 focus:opacity-100 active:opacity-100 transition-opacity text-xs px-2 py-1 rounded-md bg-gray-700/80 hover:bg-gray-700 text-white border border-gray-600"
        title={copied ? t('codeBlock.copied') : t('codeBlock.copyCode')}
        aria-label={copied ? t('codeBlock.copied') : t('codeBlock.copyCode')}
      >
        {copied ? (
          <span className="flex items-center gap-1">
            <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
            {t('codeBlock.copied')}
          </span>
        ) : (
          <span className="flex items-center gap-1">
            <svg
              className="w-3.5 h-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"></path>
            </svg>
            {t('codeBlock.copy')}
          </span>
        )}
      </button>

      <SyntaxHighlighter
        language={language}
        style={oneDark}
        customStyle={{
          margin: 0,
          fontSize: '0.78rem',
          borderRadius: '0.25rem',
          padding: language && language !== 'text' ? '1.75rem 0.75rem 0.75rem 0.75rem' : '0.75rem',
        }}
        codeTagProps={{
          style: {
            fontFamily:
              'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          },
        }}
      >
        {raw}
      </SyntaxHighlighter>
    </div>
  );
};

// Detect file path patterns like "src/lib.rs:36", "README.md", "package.json"
// Also matches known extensionless files like Dockerfile, Makefile, etc.
const EXTENSIONLESS_FILES = /(?:Dockerfile|Makefile|Procfile|Gemfile|Rakefile|Vagrantfile|Brewfile|Guardfile|Justfile|Taskfile)$/;
const FILE_PATH_RE = /^([\w./@\\-][\w./@ \\-]*\.\w{1,10})(:\d+)?$/;

function isFilePath(text: string): boolean {
  const trimmed = text.trim();
  return FILE_PATH_RE.test(trimmed) || EXTENSIONLESS_FILES.test(trimmed);
}

function parseFilePath(text: string): { filePath: string; line?: string } {
  const match = text.trim().match(FILE_PATH_RE);
  if (!match) return { filePath: text.trim() };
  return { filePath: match[1], line: match[2] };
}

const markdownComponents = {
  code: CodeBlock,
  blockquote: ({ children }: { children?: React.ReactNode }) => (
    <blockquote className="border-l-2 border-border pl-3 text-muted-foreground my-2">
      {children}
    </blockquote>
  ),
  a: ({ href, children }: { href?: string; children?: React.ReactNode }) => (
    <a href={href} className="text-primary hover:underline" target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  p: ({ children }: { children?: React.ReactNode }) => <div className="mb-2 last:mb-0">{children}</div>,
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="hc-chat-table overflow-x-auto my-2 rounded-sm border border-border">
      <table className="min-w-full border-collapse">{children}</table>
    </div>
  ),
  thead: ({ children }: { children?: React.ReactNode }) => <thead className="bg-muted/60">{children}</thead>,
  th: ({ children }: { children?: React.ReactNode }) => (
    <th className="px-2 py-1.5 text-left font-semibold border-b border-border whitespace-nowrap">{children}</th>
  ),
  td: ({ children }: { children?: React.ReactNode }) => (
    <td className="px-2 py-1.5 align-top border-t border-border/60">{children}</td>
  ),
};

export function Markdown({ children, className, onFileOpen }: MarkdownProps) {
  const content = normalizeInlineCodeFences(String(children ?? ''));
  const remarkPlugins = useMemo(() => [remarkGfm, remarkMath], []);
  const rehypePlugins = useMemo(() => [rehypeKatex], []);

  const components = useMemo(() => {
    if (!onFileOpen) return markdownComponents;

    return {
      ...markdownComponents,
      // Make bold text clickable if it looks like a file path
      strong: ({ children: strongChildren }: { children?: React.ReactNode }) => {
        const text = typeof strongChildren === 'string'
          ? strongChildren
          : Array.isArray(strongChildren)
            ? strongChildren.map(c => (typeof c === 'string' ? c : '')).join('')
            : '';
        if (text && isFilePath(text)) {
          const { filePath } = parseFilePath(text);
          return (
            <button
              onClick={() => onFileOpen(filePath)}
              className="font-semibold text-primary hover:underline cursor-pointer"
              title={`Open ${filePath}`}
            >
              {strongChildren}
            </button>
          );
        }
        return <strong>{strongChildren}</strong>;
      },
      // Make inline code clickable if it looks like a file path
      code: (props: CodeBlockProps) => {
        const { node, inline, children: codeChildren } = props;
        const raw = Array.isArray(codeChildren) ? codeChildren.join('') : String(codeChildren ?? '');
        const inlineDetected = inline || (node && node.type === 'inlineCode');
        const looksMultiline = /[\r\n]/.test(raw);
        const shouldInline = inlineDetected || !looksMultiline;

        if (shouldInline && isFilePath(raw)) {
          const { filePath } = parseFilePath(raw);
          return (
            <button
              onClick={() => onFileOpen(filePath)}
              className="font-mono text-[0.88em] px-1 py-px rounded-sm bg-accent text-accent-foreground hover:underline cursor-pointer"
              title={`Open ${filePath}`}
            >
              {codeChildren}
            </button>
          );
        }

        return <CodeBlock {...props} />;
      },
    };
  }, [onFileOpen]);

  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components as any}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
