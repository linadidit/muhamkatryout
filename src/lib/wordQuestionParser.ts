import * as mammoth from 'mammoth';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import {
  OPTION_LETTERS,
  type CbtQuestion,
  type EducationLevel,
  type OptionLetter,
  type TrueFalseStatement,
  type TrueFalseValue,
} from '../types/cbt';
import { hasRichFormatting, sanitizeHtmlFragment } from './sanitizeHtml';

export interface ParsedWordResult {
  questions: CbtQuestion[];
  warnings: string[];
  missingKeyQuestionIds: string[];
  detectedSubject?: string;
  detectedLevel?: EducationLevel;
  hasExplicitSubjectTags: boolean;
}

interface HtmlTableCell {
  text: string;
  html: string;
}

type DocBlock =
  | {
      kind: 'line';
      text: string;
      html: string;
      tag: string;
      optionLetterHint?: OptionLetter;
      isCheckboxItem?: boolean;
    }
  | {
      kind: 'table';
      html: string;
      rows: HtmlTableCell[][];
    };

interface StimulusGroup {
  targets: Set<number>;
  blocks: DocBlock[];
}

interface DraftQuestion {
  numberLabel: string;
  subject: string;
  isComplex: boolean;
  isTrueFalse: boolean;
  questionBlocks: DocBlock[];
  options: Partial<Record<OptionLetter, string>>;
  optionsHtml: Partial<Record<OptionLetter, string>>;
  correctAnswer?: OptionLetter;
  correctAnswers: OptionLetter[];
  statements: TrueFalseStatement[];
}

const MAX_QUESTION_HTML_CHARS = 95000;
const MAX_OPTION_HTML_CHARS = 18000;
const MAX_STATEMENT_HTML_CHARS = 4500;

function normalizeAnswerLetter(raw: string): OptionLetter | null {
  const clean = raw.trim().toUpperCase();
  if (clean === 'A' || clean === 'B' || clean === 'C' || clean === 'D') {
    return clean;
  }
  return null;
}

function extractAnswerLetters(raw: string): OptionLetter[] {
  const matches = Array.from(raw.toUpperCase().matchAll(/\b([A-D])\b/g)).map(
    (m) => m[1] as OptionLetter
  );
  return OPTION_LETTERS.filter((l) => matches.includes(l));
}

function stripLeadingPrefixHtml(html: string, regex: RegExp): string {
  if (!html) return '';
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return html;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remainingText = '';
  const textNodes: Text[] = [];
  let node = walker.nextNode() as Text | null;
  while (node && remainingText.length < 40) {
    textNodes.push(node);
    remainingText += node.textContent || '';
    node = walker.nextNode() as Text | null;
  }

  const match = remainingText.match(regex);
  if (!match) return sanitizeHtmlFragment(root.innerHTML);

  let toRemove = match[0].length;
  for (const tNode of textNodes) {
    if (toRemove <= 0) break;
    const len = (tNode.textContent || '').length;
    if (len <= toRemove) {
      tNode.textContent = '';
      toRemove -= len;
    } else {
      tNode.textContent = (tNode.textContent || '').slice(toRemove);
      toRemove = 0;
    }
  }

  return sanitizeHtmlFragment(root.innerHTML);
}

function cleanOptionText(
  text: string,
  html?: string
): { text: string; html: string; markedCorrect: boolean } {
  let cleaned = text.trim();
  let cleanedHtml = html ? sanitizeHtmlFragment(html) : '';
  let markedCorrect = false;

  if (cleaned.startsWith('*')) {
    markedCorrect = true;
    cleaned = cleaned.slice(1).trim();
    if (cleanedHtml) {
      cleanedHtml = stripLeadingPrefixHtml(cleanedHtml, /^\s*\*\s*/);
    }
  }
  if (/\*+$/.test(cleaned)) {
    markedCorrect = true;
    cleaned = cleaned.replace(/\*+$/, '').trim();
  }
  if (/\((benar|kunci)\)$/i.test(cleaned)) {
    markedCorrect = true;
    cleaned = cleaned.replace(/\((benar|kunci)\)$/i, '').trim();
  }

  return {
    text: cleaned,
    html: cleanedHtml || cleaned,
    markedCorrect,
  };
}

async function compressDataUrlImage(dataUrl: string): Promise<string> {
  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    dataUrl.length < 32000
  ) {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 760;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const webp = canvas.toDataURL('image/webp', 0.82);
        if (webp.startsWith('data:image/webp') && webp.length < dataUrl.length) {
          resolve(webp);
          return;
        }
        const jpeg = canvas.toDataURL('image/jpeg', 0.82);
        resolve(jpeg.length < dataUrl.length ? jpeg : dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function optimizeDocumentImages(htmlDoc: globalThis.Document): Promise<void> {
  const images = Array.from(htmlDoc.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      const src = (img.getAttribute('src') || '').trim();
      if (!src.startsWith('data:image/')) {
        img.remove();
        return;
      }
      const compressed = await compressDataUrlImage(src);
      img.setAttribute('src', compressed);
    })
  );
}

function parseBulkQuestionTables(
  doc: globalThis.Document,
  defaultSubject: string
): CbtQuestion[] | null {
  const tables = Array.from(doc.querySelectorAll('table'));
  if (tables.length === 0) return null;

  const parsed: CbtQuestion[] = [];
  const now = new Date().toISOString();

  for (const table of tables) {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length === 0) continue;

    const firstRowCells = Array.from(rows[0].querySelectorAll('th, td')).map(
      (cell) => (cell.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase()
    );
    const hasExplicitHeader =
      firstRowCells.length >= 6 &&
      (firstRowCells.some((c) => c.includes('pertanyaan') || c.includes('soal')) &&
        firstRowCells.some((c) => c.includes('kunci') || c.includes('jawaban')));

    const candidateQuestions: CbtQuestion[] = [];

    for (const row of rows) {
      const cellEls = Array.from(row.querySelectorAll('th, td'));
      const cells = cellEls.map((cell) =>
        (cell.textContent || '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length < 6) continue;

      const joinedHeader = cells.join(' ').toLowerCase();
      if (
        (joinedHeader.includes('pertanyaan') || joinedHeader.includes('soal')) &&
        (joinedHeader.includes('kunci') ||
          joinedHeader.includes('opsi a') ||
          joinedHeader.includes('pilihan a'))
      ) {
        continue;
      }

      let subject = defaultSubject;
      let qIdx = 0;

      if (cells.length === 6) {
        qIdx = 0;
      } else if (cells.length === 7) {
        const firstIsNum = /^\d+\.?$/.test(cells[0]);
        if (firstIsNum) {
          qIdx = 1;
        } else {
          subject = cells[0] || defaultSubject;
          qIdx = 1;
        }
      } else {
        subject = cells[1] || defaultSubject;
        qIdx = 2;
      }

      const qCell = cellEls[qIdx];
      const optACell = cellEls[qIdx + 1];
      const optBCell = cellEls[qIdx + 2];
      const optCCell = cellEls[qIdx + 3];
      const optDCell = cellEls[qIdx + 4];
      const keyRaw = cells[qIdx + 5] || '';

      const questionText = (qCell?.textContent || '').replace(/\s+/g, ' ').trim();
      const optA = (optACell?.textContent || '').replace(/\s+/g, ' ').trim();
      const optB = (optBCell?.textContent || '').replace(/\s+/g, ' ').trim();
      const optC = (optCCell?.textContent || '').replace(/\s+/g, ' ').trim();
      const optD = (optDCell?.textContent || '').replace(/\s+/g, ' ').trim();

      const keys = extractAnswerLetters(keyRaw);
      if (!questionText || !optA || !optB || !optC || !optD || keys.length === 0) {
        continue;
      }

      const qHtmlRaw = sanitizeHtmlFragment(qCell?.innerHTML || '');
      const optsHtmlRaw: [string, string, string, string] = [
        sanitizeHtmlFragment(optACell?.innerHTML || '') || optA,
        sanitizeHtmlFragment(optBCell?.innerHTML || '') || optB,
        sanitizeHtmlFragment(optCCell?.innerHTML || '') || optC,
        sanitizeHtmlFragment(optDCell?.innerHTML || '') || optD,
      ];

      const isMulti = keys.length > 1;
      const qItem: CbtQuestion = {
        id: `q-word-${Date.now()}-${parsed.length + candidateQuestions.length}-${Math.random()
          .toString(36)
          .slice(2, 6)}`,
        subject: (subject || defaultSubject).slice(0, 80),
        question: questionText.slice(0, 2000),
        questionType: isMulti ? 'multiple_response' : 'multiple_choice',
        options: [
          optA.slice(0, 500),
          optB.slice(0, 500),
          optC.slice(0, 500),
          optD.slice(0, 500),
        ],
        correctAnswer: keys[0],
        orderIndex: parsed.length + candidateQuestions.length,
        updatedAt: now,
      };

      if (hasRichFormatting(qHtmlRaw) && qHtmlRaw.length <= MAX_QUESTION_HTML_CHARS) {
        qItem.questionHtml = qHtmlRaw;
      }
      if (
        optsHtmlRaw.some((h) => hasRichFormatting(h)) &&
        optsHtmlRaw.every((h) => h.length <= MAX_OPTION_HTML_CHARS)
      ) {
        qItem.optionsHtml = optsHtmlRaw;
      }
      if (isMulti) {
        qItem.correctAnswers = keys;
      }

      candidateQuestions.push(qItem);
    }

    if (
      candidateQuestions.length > 0 &&
      (hasExplicitHeader || candidateQuestions.length >= 2)
    ) {
      parsed.push(...candidateQuestions);
    }
  }

  return parsed.length > 0 ? parsed : null;
}

function splitElementByBr(el: HTMLElement): Array<{ text: string; html: string }> {
  const rawHtml = el.innerHTML;
  if (!/<br\s*\/?>/i.test(rawHtml)) {
    const cleanHtml = sanitizeHtmlFragment(rawHtml);
    const text = (el.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text && !/<img\b/i.test(cleanHtml)) return [];
    return [{ text, html: cleanHtml }];
  }

  const parts = rawHtml.split(/<br\s*\/?>/i);
  const results: Array<{ text: string; html: string }> = [];
  for (const part of parts) {
    const tmp = document.createElement('div');
    tmp.innerHTML = part;
    const cleanHtml = sanitizeHtmlFragment(tmp.innerHTML);
    const text = (tmp.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (text || /<img\b/i.test(cleanHtml)) {
      results.push({ text, html: cleanHtml });
    }
  }
  return results;
}

function extractDocumentBlocks(body: HTMLElement): DocBlock[] {
  const blocks: DocBlock[] = [];

  function walk(node: Node, listDepth = 0): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent || '').replace(/\u00a0/g, ' ').trim();
      if (txt) {
        blocks.push({ kind: 'line', text: txt, html: txt, tag: 'p' });
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'table') {
      const rows: HtmlTableCell[][] = Array.from(el.querySelectorAll('tr')).map(
        (tr) =>
          Array.from(tr.querySelectorAll('th, td')).map((cell) => ({
            text: (cell.textContent || '')
              .replace(/\u00a0/g, ' ')
              .replace(/\s+/g, ' ')
              .trim(),
            html: sanitizeHtmlFragment(cell.innerHTML),
          }))
      );
      const cleanTableHtml = sanitizeHtmlFragment(el.outerHTML);
      if (rows.length > 0 && cleanTableHtml) {
        blocks.push({
          kind: 'table',
          html: cleanTableHtml,
          rows,
        });
      }
      return;
    }

    if (tag === 'ol' || tag === 'ul') {
      const listItems = Array.from(el.children).filter(
        (c) => c.tagName.toLowerCase() === 'li'
      ) as HTMLElement[];
      const listType = el.getAttribute('type') || '';

      const prevBlock = blocks[blocks.length - 1];
      const prevIsNumberedStem =
        prevBlock?.kind === 'line' &&
        /^(?:(?:soal|no\.?)\s*)?\d+\s*[.):-]\s*/i.test(prevBlock.text);

      const isOptionList =
        listDepth > 0 ||
        listType === 'A' ||
        listType === 'a' ||
        (tag === 'ol' &&
          listItems.length === 4 &&
          prevIsNumberedStem &&
          listItems.every((li) => !li.querySelector('ol, ul, table')));

      // Preserve simple bulleted lists inside stimulus/stem when items aren't options or numbered questions
      const looksLikeBulletStimulus =
        tag === 'ul' &&
        listDepth === 0 &&
        !isOptionList &&
        listItems.every((li) => {
          const t = (li.textContent || '').trim();
          return (
            !/^(?:\d+[.)]|(?:[□☐☑✓✔]\s*)?[A-Da-d][.)]|kunci|jawaban)/i.test(
              t
            ) && !li.querySelector('ol, ul, table')
          );
        });

      if (looksLikeBulletStimulus) {
        const cleanListHtml = sanitizeHtmlFragment(el.outerHTML);
        const bulletText = listItems
          .map((li) => `• ${(li.textContent || '').replace(/\s+/g, ' ').trim()}`)
          .join('\n');
        if (bulletText.trim()) {
          blocks.push({
            kind: 'line',
            text: bulletText,
            html: cleanListHtml,
            tag: 'ul',
          });
        }
        return;
      }

      listItems.forEach((li, idx) => {
        const letterHint = isOptionList ? OPTION_LETTERS[idx] : undefined;
        const prefix = isOptionList
          ? `${OPTION_LETTERS[idx] ?? ''}. `
          : `${idx + 1}. `;

        const hasNestedBlock = Boolean(li.querySelector('ol, ul, table'));
        if (!hasNestedBlock) {
          const parts = splitElementByBr(li);
          parts.forEach((part, partIdx) => {
            const alreadyPrefixed =
              /^(?:[□☐☑✓✔]\s*)?(?:\d+[.)]|[A-Da-d][.)]|kunci|jawaban|mapel|petunjuk)/i.test(
                part.text
              );
            const finalText =
              partIdx === 0 && !alreadyPrefixed
                ? `${prefix}${part.text}`
                : part.text;
            const finalHtml =
              partIdx === 0 && !alreadyPrefixed
                ? `${prefix}${part.html}`
                : part.html;

            blocks.push({
              kind: 'line',
              text: finalText,
              html: finalHtml,
              tag: 'li',
              optionLetterHint: letterHint,
            });
          });
        } else {
          let firstTextAdded = false;
          for (const child of Array.from(li.childNodes)) {
            if (
              child.nodeType === Node.ELEMENT_NODE &&
              ['ol', 'ul', 'table'].includes(
                (child as HTMLElement).tagName.toLowerCase()
              )
            ) {
              walk(child, listDepth + 1);
            } else if (child.nodeType === Node.ELEMENT_NODE) {
              const parts = splitElementByBr(child as HTMLElement);
              for (const part of parts) {
                if (!firstTextAdded) {
                  const alreadyPrefixed = /^(?:\d+[.)]|soal\s+\d+)/i.test(
                    part.text
                  );
                  blocks.push({
                    kind: 'line',
                    text: alreadyPrefixed ? part.text : `${prefix}${part.text}`,
                    html: alreadyPrefixed ? part.html : `${prefix}${part.html}`,
                    tag: 'li',
                  });
                  firstTextAdded = true;
                } else {
                  blocks.push({
                    kind: 'line',
                    text: part.text,
                    html: part.html,
                    tag: 'p',
                  });
                }
              }
            } else {
              const txt = (child.textContent || '')
                .replace(/\u00a0/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
              if (txt) {
                if (!firstTextAdded) {
                  const alreadyPrefixed = /^(?:\d+[.)]|soal\s+\d+)/i.test(txt);
                  blocks.push({
                    kind: 'line',
                    text: alreadyPrefixed ? txt : `${prefix}${txt}`,
                    html: alreadyPrefixed ? txt : `${prefix}${txt}`,
                    tag: 'li',
                  });
                  firstTextAdded = true;
                } else {
                  blocks.push({ kind: 'line', text: txt, html: txt, tag: 'p' });
                }
              }
            }
          }
        }
      });
      return;
    }

    if (tag === 'img') {
      const cleanImg = sanitizeHtmlFragment(el.outerHTML);
      if (cleanImg) {
        blocks.push({
          kind: 'line',
          text: '[Gambar]',
          html: cleanImg,
          tag: 'img',
        });
      }
      return;
    }

    if (['p', 'h1', 'h2', 'h3', 'h4', 'div', 'blockquote'].includes(tag)) {
      const hasBlockChildren = Array.from(el.children).some((c) =>
        ['p', 'ol', 'ul', 'div', 'table', 'h1', 'h2', 'h3', 'h4', 'blockquote'].includes(
          c.tagName.toLowerCase()
        )
      );
      if (!hasBlockChildren) {
        const parts = splitElementByBr(el);
        for (const part of parts) {
          blocks.push({
            kind: 'line',
            text: part.text,
            html: part.html,
            tag,
          });
        }
        return;
      }
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child, listDepth);
    }
  }

  walk(body, 0);
  return blocks;
}

function isTrueFalseTable(rows: HtmlTableCell[][]): {
  stmtCol: number;
  benarCol: number;
  salahCol: number;
  noCol: number;
} | null {
  if (rows.length < 2) return null;
  const header = rows[0].map((c) => c.text.toLowerCase());
  if (header.length < 3) return null;

  const benarCol = header.findIndex((h) => /\bbenar\b|^b$/.test(h));
  const salahCol = header.findIndex((h) => /\bsalah\b|^s$/.test(h));
  if (benarCol === -1 || salahCol === -1 || benarCol === salahCol) {
    return null;
  }

  const noCol = header.findIndex((h) => /^(?:no\.?|nomor|abjad)$/.test(h));
  let stmtCol = header.findIndex((h) =>
    /pernyataan|kalimat|deskripsi|uraian|keterangan/.test(h)
  );
  if (stmtCol === -1) {
    stmtCol = header.findIndex(
      (_, idx) => idx !== benarCol && idx !== salahCol && idx !== noCol
    );
  }
  if (stmtCol === -1) return null;

  return { stmtCol, benarCol, salahCol, noCol };
}

function isFrontMatterTable(rows: HtmlTableCell[][]): boolean {
  if (rows.length === 0 || rows[0].length !== 2) return false;
  const header = rows[0].map((c) => c.text.toLowerCase());
  return (
    (header[0].includes('komponen') && header[1].includes('keterangan')) ||
    (header[0].includes('identitas') && header.length <= 2)
  );
}

function detectTargetQuestionNumbers(text: string): number[] | null {
  const trimmed = text.trim();
  // Do not mistake an actual numbered question (e.g. "1. Berdasarkan teks nomor 2...") for a stimulus header
  if (/^\d+\s*[.):]\s+/.test(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  const hasCue =
    /^(?:informasi|bacaan|teks|wacana|cerita|kutipan|puisi|pantun|dialog|surat|tabel|gambar|grafik|infografis|data|stimulus|perhatikan|gunakan|bacalah|amati|simaklah)\b/i.test(
      lower
    ) ||
    /(?:untuk\s+(?:menjawab\s+)?(?:soal\s+|pertanyaan\s+)?(?:nomor|no\.?)|menjawab\s+(?:soal\s+|pertanyaan\s+)?(?:nomor|no\.?)|untuk\s+nomor|soal\s+nomor|pertanyaan\s+nomor)\s*\d+/i.test(
      lower
    );

  if (!hasCue) return null;

  // Match range: "nomor 1–5", "soal 1 s.d. 3", "nomor 4 sampai dengan 6", "nomor 1 s/d 5"
  const rangeMatch = trimmed.match(
    /(?:nomor|no\.?|soal|pertanyaan)\s*(\d+)\s*(?:-|–|—|s\s*[./]\s*d\.?|sampai(?:\s+dengan)?|hingga)\s*(?:(?:nomor|no\.?)\s*)?(\d+)/i
  );
  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (start > 0 && end >= start && end - start <= 15) {
      const nums: number[] = [];
      for (let i = start; i <= end; i += 1) nums.push(i);
      return nums;
    }
  }

  // Match list: "nomor 17, 18, dan 19" or "nomor 4 dan 5"
  const listMatch = trimmed.match(
    /(?:nomor|no\.?|soal|pertanyaan)\s*((?:\d+(?:\s*(?:,|dan|&)\s*\d+)+))/i
  );
  if (listMatch) {
    const nums = Array.from(listMatch[1].matchAll(/\d+/g))
      .map((m) => Number(m[0]))
      .filter((n) => n > 0 && n <= 500);
    if (nums.length > 0) return nums;
  }

  // Match single: "Informasi untuk nomor 16:"
  const singleMatch = trimmed.match(/(?:nomor|no\.?|soal|pertanyaan)\s*(\d+)/i);
  if (singleMatch) {
    const n = Number(singleMatch[1]);
    if (n > 0 && n <= 500) return [n];
  }

  return null;
}

function parseTrueFalseAnswerRest(rest: string): Record<number, TrueFalseValue> | null {
  const tfMap: Record<number, TrueFalseValue> = {};

  // Format: "a Benar; b Salah; c Benar" or "a. Benar, b. Salah" or "a: B, b: S"
  const labeledMatches = Array.from(
    rest.matchAll(
      /(?:^|[;,.\s])([a-fA-F]|\d)\s*(?:[.):-]\s*(benar|salah|b|s)|[.):-]?\s*(benar|salah))\b/gi
    )
  );
  if (labeledMatches.length >= 2) {
    for (const m of labeledMatches) {
      const rawLabel = m[1].toLowerCase();
      const idx = /^\d$/.test(rawLabel)
        ? Number(rawLabel) - 1
        : rawLabel.charCodeAt(0) - 97;
      const valClean = (m[2] || m[3] || '').toLowerCase();
      if (idx >= 0 && idx < 6 && valClean) {
        tfMap[idx] = valClean.startsWith('b') ? 'Benar' : 'Salah';
      }
    }
    if (Object.keys(tfMap).length > 0) return tfMap;
  }

  // Sequential format: "Benar, Salah, Benar"
  const seqMatches = Array.from(rest.matchAll(/\b(benar|salah)\b/gi));
  if (seqMatches.length >= 2) {
    seqMatches.forEach((m, idx) => {
      if (idx < 6) {
        tfMap[idx] = m[1].toLowerCase() === 'benar' ? 'Benar' : 'Salah';
      }
    });
    return tfMap;
  }

  return null;
}

function isBoldHeadingDivider(block: DocBlock, line: string): boolean {
  if (block.kind !== 'line') return false;
  if (/^h[1-4]$/.test(block.tag) && line.length <= 80 && !/[?]$/.test(line)) {
    return true;
  }
  const trimmedHtml = block.html.trim();
  const isWrappedInStrong =
    /^<(?:strong|b)>[\s\S]+<\/(?:strong|b)>$/i.test(trimmedHtml) ||
    /^<p>\s*<(?:strong|b)>[\s\S]+<\/(?:strong|b)>\s*<\/p>$/i.test(trimmedHtml);
  return (
    isWrappedInStrong &&
    line.length <= 60 &&
    !/^\d+[.)]/.test(line) &&
    !/[?…]|\.{3,}/.test(line)
  );
}

function isPassageStarterLine(line: string): boolean {
  return /^(?:teks|bacaan|wacana|cerita|artikel|kutipan|puisi|pantun|dialog|surat|tabel|gambar|grafik|infografis|stimulus)\b/i.test(
    line
  );
}

function isSingleTopicDividerBlock(block: DocBlock): boolean {
  if (block.kind !== 'line') return false;
  const line = block.text.replace(/\u00a0/g, ' ').trim();
  if (!line || /<img\b/i.test(block.html)) return false;
  if (isPassageStarterLine(line)) return false;
  return isBoldHeadingDivider(block, line) && line.length <= 45;
}

function isTopCoverMetadataLine(line: string): boolean {
  if (
    /^(?:alokasi\s*waktu|waktu|durasi|jumlah\s*soal|bentuk\s*soal|tahun\s*(?:ajaran|pelajaran)|kurikulum|fase|jenjang|penyusun|hari\/tanggal)\s*[:=-]/i.test(
      line
    )
  ) {
    return true;
  }
  if (
    !isPassageStarterLine(line) &&
    /^(?:latihan|prediksi|tryout|try\s*out|asesmen|ujian|evaluasi|paket\s*\d+)\b/i.test(
      line
    ) &&
    line.length <= 90 &&
    !/[?…]|\.{3,}/.test(line)
  ) {
    return true;
  }
  return false;
}

function isNoiseOrScratchLine(line: string): boolean {
  if (/^ruang\s+pengerjaan\s*[:=-]?/i.test(line)) return true;
  if (/^[_\-—–.\s]{4,}$/.test(line)) return true;
  if (/^(?:nama|kelas|sekolah|tanggal|nis|no\.?\s*absen)\s*[:=]\s*[_\s.]*$/i.test(line)) {
    return true;
  }
  if (/^identitas\s+peserta\s*$/i.test(line)) return true;
  if (/^latihan\s+tka.*\|\s*\d+$/i.test(line)) return true;
  if (/^halaman\s+\d+(?:\s*(?:dari|\/)\s*\d+)?$/i.test(line)) return true;
  return false;
}

function isFooterEndSection(line: string): boolean {
  return /^(?:pedoman\s+penilaian|acuan\s+penyusunan|sumber\s+soal)\b/i.test(
    line
  );
}

function buildHtmlFromBlocks(blocks: DocBlock[]): {
  plain: string;
  html?: string;
} {
  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  for (const blk of blocks) {
    if (blk.kind === 'table') {
      const tableText = blk.rows
        .map((row) => row.map((c) => c.text).join(' | '))
        .join('\n');
      if (tableText.trim()) plainParts.push(tableText);
      if (blk.html) htmlParts.push(blk.html);
    } else {
      if (blk.text.trim()) plainParts.push(blk.text.trim());
      if (blk.html) {
        const isAlreadyBlock = /^<(?:p|ul|ol|table|blockquote|h[1-4]|div)\b/i.test(
          blk.html.trim()
        );
        htmlParts.push(
          isAlreadyBlock ? blk.html : `<p>${blk.html}</p>`
        );
      }
    }
  }

  const plain = plainParts.join('\n').trim();
  const joinedHtml = sanitizeHtmlFragment(htmlParts.join(''));
  const useHtml =
    joinedHtml.length > 0 &&
    (blocks.some((b) => b.kind === 'table') ||
      blocks.length > 1 ||
      hasRichFormatting(joinedHtml));

  if (!useHtml) {
    return { plain };
  }

  if (joinedHtml.length <= MAX_QUESTION_HTML_CHARS) {
    return { plain, html: joinedHtml };
  }

  // If embedded base64 images exceed budget, strip oversized images gracefully while preserving tables/formatting
  const parser = new DOMParser();
  const tmpDoc = parser.parseFromString(joinedHtml, 'text/html');
  for (const img of Array.from(tmpDoc.querySelectorAll('img'))) {
    img.remove();
    if (tmpDoc.body.innerHTML.length <= MAX_QUESTION_HTML_CHARS) break;
  }
  const trimmedHtml = sanitizeHtmlFragment(tmpDoc.body.innerHTML);
  return {
    plain,
    html:
      trimmedHtml.length <= MAX_QUESTION_HTML_CHARS
        ? trimmedHtml
        : undefined,
  };
}

const KNOWN_SUBJECT_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bbahasa\s+indonesia\b|\bb\.?\s*indonesia\b|\bbhs\.?\s*indonesia\b/i, label: 'Bahasa Indonesia' },
  { pattern: /\bbahasa\s+inggris\b|\bb\.?\s*inggris\b|\bbhs\.?\s*inggris\b|\benglish\b/i, label: 'Bahasa Inggris' },
  { pattern: /\bbahasa\s+jawa\b|\bbasa\s+jawa\b/i, label: 'Bahasa Jawa' },
  { pattern: /\bbahasa\s+sunda\b|\bbasa\s+sunda\b/i, label: 'Bahasa Sunda' },
  { pattern: /\bmatematika\b|\bmtk\b/i, label: 'Matematika' },
  { pattern: /\bilmu\s+pengetahuan\s+alam\s+dan\s+sosial\b|\bipas\b/i, label: 'IPAS' },
  { pattern: /\bilmu\s+pengetahuan\s+alam\b|\bipa\b/i, label: 'IPA' },
  { pattern: /\bilmu\s+pengetahuan\s+sosial\b|\bips\b/i, label: 'IPS' },
  { pattern: /\bpendidikan\s+pancasila\b|\bppkn\b|\bpkn\b/i, label: 'PPKn' },
  { pattern: /\bpendidikan\s+agama\s+islam\b|\bpai\b|\bpendidikan\s+agama\b/i, label: 'Pendidikan Agama' },
  { pattern: /\bseni\s+budaya\b|\bsbdp\b|\bseni\s+rupa\b|\bseni\s+musik\b/i, label: 'Seni Budaya' },
  { pattern: /\bpjok\b|\bpendidikan\s+jasmani\b|\bpenjas\b/i, label: 'PJOK' },
  { pattern: /\binformatika\b|\btik\b/i, label: 'Informatika' },
  { pattern: /\bprakarya\b/i, label: 'Prakarya' },
  { pattern: /\bbahasa\s+arab\b|\bb\.?\s*arab\b/i, label: 'Bahasa Arab' },
  { pattern: /\bfikih\b|\bfiqih\b/i, label: 'Fikih' },
  { pattern: /\bakidah\s+akhlak\b|\baqidah\s+akhlak\b/i, label: 'Akidah Akhlak' },
  { pattern: /\bsejarah\s+kebudayaan\s+islam\b|\bski\b/i, label: 'SKI' },
];

function detectLevelFromTextAndFilename(
  blocks: DocBlock[],
  fileName: string
): EducationLevel | undefined {
  const topLines = blocks
    .slice(0, 20)
    .filter((b): b is Extract<DocBlock, { kind: 'line' }> => b.kind === 'line')
    .map((b) => b.text)
    .join(' ');
  const normalizedFile = fileName.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ');
  const combined = `${topLines} ${normalizedFile}`;

  if (
    /\b(?:smp|mts|tsanawiyah|menengah\s+pertama|kelas\s*(?:vii|viii|ix|7|8|9))\b/i.test(
      combined
    )
  ) {
    return 'SMP/MTs';
  }
  if (
    /\b(?:sd|mi|ibtidaiyah|sekolah\s+dasar|kelas\s*(?:i|ii|iii|iv|v|vi|[1-6]))\b/i.test(
      combined
    )
  ) {
    return 'SD/MI';
  }
  return undefined;
}

function detectSubjectFromTextAndFilename(
  blocks: DocBlock[],
  fileName: string
): string {
  const topLines = blocks
    .slice(0, 15)
    .filter((b): b is Extract<DocBlock, { kind: 'line' }> => b.kind === 'line')
    .map((b) => b.text)
    .join(' ');

  for (const item of KNOWN_SUBJECT_PATTERNS) {
    if (item.pattern.test(topLines)) {
      return item.label;
    }
  }

  const normalizedFile = fileName
    .replace(/\.docx$/i, '')
    .replace(/[_-]+/g, ' ');
  for (const item of KNOWN_SUBJECT_PATTERNS) {
    if (item.pattern.test(normalizedFile)) {
      return item.label;
    }
  }

  return '';
}

export async function parseQuestionsFromWordFile(
  file: File,
  defaultSubject: string,
  defaultLevel?: EducationLevel
): Promise<ParsedWordResult> {
  const arrayBuffer = await file.arrayBuffer();
  const mammothCompat = mammoth as unknown as {
    convertToHtml?: typeof mammoth.convertToHtml;
    default?: { convertToHtml?: typeof mammoth.convertToHtml };
  };
  const convertToHtmlFn =
    mammothCompat.convertToHtml ?? mammothCompat.default?.convertToHtml;
  if (!convertToHtmlFn) {
    throw new Error('Modul pembaca Word tidak tersedia.');
  }

  const { value: rawHtml } = await convertToHtmlFn({ arrayBuffer });
  const parser = new DOMParser();
  const htmlDoc = parser.parseFromString(rawHtml, 'text/html');
  await optimizeDocumentImages(htmlDoc);

  const blocks = extractDocumentBlocks(htmlDoc.body);
  const autoDetectedSubject = detectSubjectFromTextAndFilename(
    blocks,
    file.name
  );
  const autoDetectedLevel = detectLevelFromTextAndFilename(blocks, file.name);
  const resolvedLevel: EducationLevel =
    autoDetectedLevel || defaultLevel || 'SD/MI';
  const resolvedFallbackSubject =
    defaultSubject.trim() || autoDetectedSubject || '';

  // 1. Check if document uses a 6-8 column bulk question spreadsheet table
  const bulkTableQuestions = parseBulkQuestionTables(
    htmlDoc,
    resolvedFallbackSubject
  );
  if (bulkTableQuestions && bulkTableQuestions.length > 0) {
    const firstDetected =
      bulkTableQuestions.find((q) => q.subject.trim())?.subject ||
      autoDetectedSubject;
    return {
      questions: bulkTableQuestions.map((q) => ({ ...q, level: resolvedLevel })),
      warnings: [],
      missingKeyQuestionIds: [],
      detectedSubject: firstDetected || undefined,
      detectedLevel: autoDetectedLevel,
      hasExplicitSubjectTags: bulkTableQuestions.some((q) =>
        Boolean(q.subject.trim() && q.subject.trim() !== resolvedFallbackSubject)
      ),
    };
  }

  // 2. Otherwise parse natural Word document preserving tables, images, and formatting
  const warnings: string[] = [];
  const drafts: DraftQuestion[] = [];
  const answerKeyLettersMap = new Map<number, OptionLetter[]>();
  const answerKeyTfMap = new Map<number, Record<number, TrueFalseValue>>();

  const rangedStimuli: StimulusGroup[] = [];
  let activeStimulusGroup: StimulusGroup | null = null;
  let pendingPassageBlocks: DocBlock[] = [];

  let currentSubject = resolvedFallbackSubject;
  let hasExplicitSubjectTags = false;
  let current: DraftQuestion | null = null;
  let lastOptionLetter: OptionLetter | null = null;
  let inPetunjukSection = false;
  let inAnswerKeySection = false;
  let stoppedAtFooter = false;
  let pendingKeyNum: number | null = null;

  const pushCurrent = () => {
    if (current) {
      drafts.push(current);
      current = null;
      lastOptionLetter = null;
    }
  };

  for (const block of blocks) {
    if (stoppedAtFooter) break;

    if (block.kind === 'table') {
      if (inAnswerKeySection) {
        // Check for tabular answer key: [No | Kunci/Jawaban]
        for (const row of block.rows) {
          if (row.length < 2) continue;
          const qNumMatch = row[0].text.match(/^(\d+)\.?$/);
          if (!qNumMatch) continue;
          const qNum = Number(qNumMatch[1]);
          const ansText = row.slice(1).map((c) => c.text).join(' ');
          const tfParsed = parseTrueFalseAnswerRest(ansText);
          if (tfParsed) {
            answerKeyTfMap.set(qNum, tfParsed);
          } else {
            const letters = extractAnswerLetters(ansText);
            if (letters.length > 0) {
              answerKeyLettersMap.set(qNum, letters);
            }
          }
        }
        continue;
      }

      if (drafts.length === 0 && !current && isFrontMatterTable(block.rows)) {
        pendingPassageBlocks = [];
        continue;
      }

      inPetunjukSection = false;

      const tfMeta = isTrueFalseTable(block.rows);
      if (tfMeta && current) {
        current.isTrueFalse = true;
        const extractedStatements: TrueFalseStatement[] = [];
        for (let r = 1; r < block.rows.length; r += 1) {
          const row = block.rows[r];
          const stmtCell = row[tfMeta.stmtCol];
          if (!stmtCell || !stmtCell.text) continue;

          const labelFromNo =
            tfMeta.noCol >= 0 ? row[tfMeta.noCol]?.text.replace(/[.)]/g, '').trim() : '';
          const inlineLabelMatch = stmtCell.text.match(
            /^([a-fA-F]|\d+)[.)]\s+([\s\S]+)$/
          );
          const label =
            labelFromNo ||
            inlineLabelMatch?.[1]?.toLowerCase() ||
            String.fromCharCode(97 + extractedStatements.length);
          const cleanText = inlineLabelMatch
            ? inlineLabelMatch[2].trim()
            : stmtCell.text.trim();
          const cleanHtml = inlineLabelMatch
            ? stripLeadingPrefixHtml(
                stmtCell.html,
                /^\s*(?:[a-fA-F]|\d+)[.)]\s+/
              )
            : stmtCell.html;

          const benarCellText = (row[tfMeta.benarCol]?.text || '').trim().toLowerCase();
          const salahCellText = (row[tfMeta.salahCol]?.text || '').trim().toLowerCase();
          const hasBenarMark = /^(?:[☑✓✔vx]|benar|ya)$/i.test(benarCellText);
          const hasSalahMark = /^(?:[☑✓✔vx]|salah|tidak)$/i.test(salahCellText);

          const stmtItem: TrueFalseStatement = {
            label: label.slice(0, 16),
            text: cleanText.slice(0, 500),
            correctAnswer: hasSalahMark && !hasBenarMark ? 'Salah' : 'Benar',
          };
          if (
            hasRichFormatting(cleanHtml) &&
            cleanHtml.length <= MAX_STATEMENT_HTML_CHARS
          ) {
            stmtItem.textHtml = cleanHtml;
          }
          if (!hasBenarMark && !hasSalahMark) {
            (stmtItem as TrueFalseStatement & { _unmarked?: boolean })._unmarked = true;
          }
          extractedStatements.push(stmtItem);
        }

        if (extractedStatements.length > 0) {
          current.statements = extractedStatements;
        }
        continue;
      }

      // Otherwise this is a stimulus/data table!
      if (activeStimulusGroup) {
        activeStimulusGroup.blocks.push(block);
      } else if (current && Object.keys(current.options).length === 0) {
        current.questionBlocks.push(block);
      } else {
        // Appeared before Question 1 or after previous question finished
        pushCurrent();
        pendingPassageBlocks.push(block);
      }
      continue;
    }

    // Text/image line block
    const line = block.text.replace(/\u00a0/g, ' ').trim();
    const hasImg = /<img\b/i.test(block.html);
    if (!line && !hasImg) continue;

    if (isFooterEndSection(line)) {
      pushCurrent();
      stoppedAtFooter = true;
      continue;
    }

    if (isNoiseOrScratchLine(line)) {
      if (current && Object.keys(current.options).length > 0) {
        lastOptionLetter = null;
      }
      continue;
    }

    // Detect Mapel / Mata Pelajaran header
    const subjectMatch = line.match(
      /^(?:mata\s*pelajaran|mapel)\s*[:=-]\s*(.+)$/i
    );
    if (subjectMatch) {
      inPetunjukSection = false;
      if (
        drafts.length === 0 &&
        !current &&
        pendingPassageBlocks.every(isSingleTopicDividerBlock)
      ) {
        pendingPassageBlocks = [];
      }
      const explicitSub = subjectMatch[1].trim().slice(0, 80);
      if (explicitSub) {
        currentSubject = explicitSub;
        hasExplicitSubjectTags = true;
      }
      continue;
    }

    // Detect explicit Jenjang / Tingkat header (e.g. "Jenjang: SMP/MTs")
    const levelMatch = line.match(/^(?:jenjang|tingkat)\s*[:=-]\s*(.+)$/i);
    if (levelMatch && drafts.length === 0 && !current) {
      continue;
    }

    // Detect Petunjuk pengerjaan / aturan ujian section at top of exam doc
    if (
      drafts.length === 0 &&
      !current &&
      line.length <= 70 &&
      !detectTargetQuestionNumbers(line) &&
      /^(?:petunjuk|aturan|tata\s+cara)(?:\s+[a-z]+){0,4}\s*[:=-]?$/i.test(line)
    ) {
      inPetunjukSection = true;
      pendingPassageBlocks = [];
      continue;
    }
    if (
      drafts.length === 0 &&
      !current &&
      /^(?:petunjuk|aturan|tata\s+cara)(?:\s+[a-z]+){0,3}\s*[:=-]\s*(.+)$/i.test(
        line
      ) &&
      !detectTargetQuestionNumbers(line)
    ) {
      inPetunjukSection = true;
      pendingPassageBlocks = [];
      continue;
    }

    // Detect Answer Key & Discussion section at bottom
    if (
      /^(?:kunci\s*jawaban(?:\s*(?:dan|&|\+)\s*pembahasan)?|kunci\s*(?:dan|&)\s*pembahasan|daftar\s*kunci|kunci\s*soal)\s*[:=-]?$/i.test(
        line
      )
    ) {
      pushCurrent();
      inAnswerKeySection = true;
      inPetunjukSection = false;
      activeStimulusGroup = null;
      pendingPassageBlocks = [];
      pendingKeyNum = null;
      continue;
    }

    if (inAnswerKeySection) {
      if (/^pembahasan\s+mulai\s+nomor/i.test(line)) {
        pendingKeyNum = null;
        continue;
      }

      // Pattern 1: "1. Jawaban B" or "4. Jawaban A, C, D" or "16. Jawaban a Benar; b Salah; c Benar"
      const explicitKeyMatch = line.match(
        /^(?:soal\s+|no\.?\s*)?(\d+)\s*[.):-]?\s*(?:jawaban|kunci|kj)\s*[:=-]?\s*(.+)$/i
      );
      if (explicitKeyMatch) {
        const qNum = Number(explicitKeyMatch[1]);
        const rest = explicitKeyMatch[2].trim();
        const tfParsed = parseTrueFalseAnswerRest(rest);
        if (tfParsed) {
          answerKeyTfMap.set(qNum, tfParsed);
        } else {
          // Stop before any trailing explanation sentence if present
          const keyPart = rest.split(/(?:\.\s+|[—–-]\s+|\n)/)[0] || rest;
          const letters = extractAnswerLetters(keyPart);
          if (letters.length > 0) {
            answerKeyLettersMap.set(qNum, letters);
          }
        }
        pendingKeyNum = null;
        continue;
      }

      // Pattern 2: standalone "1." followed by "Jawaban: B" on next line
      const numOnlyMatch = line.match(/^(?:soal\s+|no\.?\s*)?(\d+)\s*[.):-]?$/i);
      if (numOnlyMatch) {
        pendingKeyNum = Number(numOnlyMatch[1]);
        continue;
      }

      if (pendingKeyNum !== null) {
        const keyOnlyMatch = line.match(/^(?:jawaban|kunci|kj)\s*[:=-]?\s*(.+)$/i);
        if (keyOnlyMatch) {
          const rest = keyOnlyMatch[1].trim();
          const tfParsed = parseTrueFalseAnswerRest(rest);
          if (tfParsed) {
            answerKeyTfMap.set(pendingKeyNum, tfParsed);
          } else {
            const letters = extractAnswerLetters(rest);
            if (letters.length > 0) {
              answerKeyLettersMap.set(pendingKeyNum, letters);
            }
          }
          pendingKeyNum = null;
          continue;
        }
      }

      // Pattern 3: compact pairs like "1. B  2. C  3. D" or "4. A, C, D"
      const cleanCompactLine = line.replace(/\s+/g, ' ').trim();
      const compactPairRe =
        /^(?:(?:\d+)\s*[.):-]\s*(?:[A-Da-d](?:\s*[,;&dan\s]+\s*[A-Da-d])*)\s*)+$/i;
      if (compactPairRe.test(cleanCompactLine)) {
        const pairs = Array.from(
          cleanCompactLine.matchAll(
            /(\d+)\s*[.):-]\s*([A-Da-d](?:\s*[,;&dan\s]+\s*[A-Da-d])*)/gi
          )
        );
        for (const m of pairs) {
          const qNum = Number(m[1]);
          const letters = extractAnswerLetters(m[2]);
          if (qNum > 0 && letters.length > 0) {
            answerKeyLettersMap.set(qNum, letters);
          }
        }
        pendingKeyNum = null;
      }
      continue;
    }

    // If still inside top-of-doc Petunjuk Pengerjaan, exit cleanly once a passage, stimulus cue, or question appears
    const qStartProbe = line.match(
      /^(?:(?:soal|no\.?)\s*)?(\d+)\s*[.):-]\s*(.+)$/i
    );
    const stimulusTargets = detectTargetQuestionNumbers(line);
    if (inPetunjukSection) {
      const isInstructionItem =
        Boolean(qStartProbe) &&
        Number(qStartProbe?.[1]) <= 15 &&
        !/[?…]|\.{3,}/.test(qStartProbe?.[2] || '');

      if (isInstructionItem) {
        continue;
      }

      const startsPassageOrExam =
        Boolean(qStartProbe) ||
        Boolean(stimulusTargets) ||
        isPassageStarterLine(line) ||
        isBoldHeadingDivider(block, line) ||
        hasImg ||
        line.length > 180;

      if (!startsPassageOrExam) {
        continue;
      }
      inPetunjukSection = false;
    }

    // Skip cover titles / exam header metadata right at the very top before any passage or question
    if (
      drafts.length === 0 &&
      !current &&
      !activeStimulusGroup &&
      pendingPassageBlocks.length === 0 &&
      !stimulusTargets &&
      !qStartProbe &&
      isTopCoverMetadataLine(line)
    ) {
      continue;
    }

    // Check if this line introduces or concludes a shared stimulus for specific question number(s)
    // e.g., "Bacalah kembali teks ini untuk menjawab soal nomor 1–5." (bottom cue)
    // or "Gunakan tabel berikut untuk menjawab soal nomor 17–19." (top cue)
    if (stimulusTargets && stimulusTargets.length > 0) {
      pushCurrent();
      const carriedBlocks = pendingPassageBlocks.filter(
        (b, idx, arr) =>
          !(idx === 0 && arr.length > 1 && isSingleTopicDividerBlock(b))
      );
      pendingPassageBlocks = [];
      activeStimulusGroup = {
        targets: new Set(stimulusTargets),
        blocks: [...carriedBlocks, block],
      };
      rangedStimuli.push(activeStimulusGroup);
      continue;
    }

    // Detect Pilihan Ganda Kompleks instruction line inside an active question
    if (
      current &&
      /pilihan\s*ganda\s*kompleks/i.test(line) &&
      line.length <= 140
    ) {
      current.isComplex = true;
      continue;
    }

    // Detect per-question inline answer key: "Kunci: B" or "Kunci: A, C, D" or "Kunci: a Benar, b Salah"
    const keyLineMatch = line.match(
      /^(?:kunci\s*jawaban|kunci|jawaban|kj)\s*[:=-]\s*(.+)$/i
    );
    if (keyLineMatch && current) {
      const rest = keyLineMatch[1].trim();
      if (current.isTrueFalse) {
        const tfParsed = parseTrueFalseAnswerRest(rest);
        if (tfParsed) {
          current.statements = current.statements.map((stmt, idx) => ({
            ...stmt,
            correctAnswer: tfParsed[idx] ?? stmt.correctAnswer,
          }));
        }
      } else {
        const letters = extractAnswerLetters(rest);
        if (letters.length > 0) {
          current.correctAnswer = letters[0];
          current.correctAnswers = letters;
          if (letters.length > 1) {
            current.isComplex = true;
          }
        }
      }
      lastOptionLetter = null;
      continue;
    }

    // Handle options inside an active question
    const checkboxChecked = /^(?:[☑✓✔]|\[\s*[xX]\s*\])/.test(line);
    const hasCheckboxGlyph = /^(?:[□☐☑✓✔]|\[\s*[xX ]?\s*\])/.test(line);
    const lineWithoutBox = line
      .replace(/^(?:[□☐☑✓✔]|\[\s*[xX ]?\s*\])\s*/, '')
      .trim();

    if (hasCheckboxGlyph && current) {
      current.isComplex = true;
    }

    // Detect inline multiple options on same line: "A. 10   B. 20   C. 30   D. 40"
    const multiOptMatches = Array.from(
      lineWithoutBox.matchAll(
        /(?:^|\s)(\*?\s*(?:\([A-Da-d]\)|[A-Da-d][.)])\s+)(.+?)(?=(?:\s+\*?\s*(?:\([A-Da-d]\)|[A-Da-d][.)])\s+)|$)/g
      )
    );
    if (multiOptMatches.length >= 2 && current) {
      for (const match of multiOptMatches) {
        const prefix = match[1].trim();
        const letterMatch = prefix.match(/([A-Da-d])/);
        if (!letterMatch) continue;
        const letter = normalizeAnswerLetter(letterMatch[1]);
        if (!letter) continue;

        const hasStarInPrefix = prefix.startsWith('*');
        const cleaned = cleanOptionText(match[2]);
        current.options[letter] = cleaned.text;
        current.optionsHtml[letter] = cleaned.html;
        if (hasStarInPrefix || cleaned.markedCorrect) {
          current.correctAnswer = current.correctAnswer ?? letter;
          if (!current.correctAnswers.includes(letter)) {
            current.correctAnswers.push(letter);
          }
        }
        lastOptionLetter = letter;
      }
      continue;
    }

    // Detect single option line: "A. ...", "a) ...", "(A) ...", "□ A. ...", "*A. ..."
    const singleOptMatch = lineWithoutBox.match(
      /^(\*?)\s*(?:\(([A-Da-d])\)|([A-Da-d])[.)])\s+(.+)$/
    );
    if (singleOptMatch && current) {
      const letterRaw = singleOptMatch[2] || singleOptMatch[3];
      const letter = normalizeAnswerLetter(letterRaw);
      // Avoid mistaking "a. ..." statement row if question already marked true_false
      if (letter && !current.isTrueFalse) {
        const hasStarPrefix = singleOptMatch[1] === '*' || checkboxChecked;
        const htmlWithoutOptPrefix = stripLeadingPrefixHtml(
          block.html,
          /^\s*(?:[□☐☑✓✔]|\[\s*[xX ]?\s*\])?\s*\*?\s*(?:\([A-Da-d]\)|[A-Da-d][.)])\s+/
        );
        const cleaned = cleanOptionText(singleOptMatch[4], htmlWithoutOptPrefix);
        current.options[letter] = cleaned.text;
        current.optionsHtml[letter] = cleaned.html;
        if (hasStarPrefix || cleaned.markedCorrect) {
          current.correctAnswer = current.correctAnswer ?? letter;
          if (!current.correctAnswers.includes(letter)) {
            current.correctAnswers.push(letter);
          }
        }
        lastOptionLetter = letter;
        continue;
      }
    }

    // Detect new question start: "1. ...", "1) ...", "Soal 1: ...", "No. 1 ..."
    if (qStartProbe) {
      const bodyText = qStartProbe[2].trim();

      activeStimulusGroup = null;
      pushCurrent();

      const bodyHtml = stripLeadingPrefixHtml(
        block.html,
        /^\s*(?:(?:soal|no\.?)\s*)?\d+\s*[.):-]\s*/i
      );

      const initialBlocks: DocBlock[] = [];
      if (pendingPassageBlocks.length > 0) {
        const isOnlyTopicDivider =
          pendingPassageBlocks.length === 1 &&
          isSingleTopicDividerBlock(pendingPassageBlocks[0]);
        if (!isOnlyTopicDivider) {
          initialBlocks.push(...pendingPassageBlocks);
        }
        pendingPassageBlocks = [];
      }
      initialBlocks.push({
        kind: 'line',
        text: bodyText,
        html: bodyHtml || bodyText,
        tag: block.tag,
      });

      current = {
        numberLabel: qStartProbe[1],
        subject: currentSubject,
        isComplex: false,
        isTrueFalse: false,
        questionBlocks: initialBlocks,
        options: {},
        optionsHtml: {},
        correctAnswers: [],
        statements: [],
      };
      continue;
    }

    // Non-numbered text or image line
    if (activeStimulusGroup) {
      activeStimulusGroup.blocks.push(block);
      continue;
    }

    if (current) {
      const hasNoOptionsYet =
        Object.keys(current.options).length === 0 &&
        !current.isTrueFalse &&
        current.statements.length === 0;

      // Safety guard: if an unlabelled top-of-doc numbered instruction line had 0 options and a passage title starts right after it,
      // do not let the stray instruction line swallow the reading passage.
      if (
        drafts.length === 0 &&
        hasNoOptionsYet &&
        current.questionBlocks.length === 1 &&
        isPassageStarterLine(line)
      ) {
        const firstText =
          current.questionBlocks[0].kind === 'line'
            ? current.questionBlocks[0].text
            : '';
        if (!/[?…]|\.{3,}/.test(firstText) && firstText.length <= 160) {
          current = null;
          lastOptionLetter = null;
          pendingPassageBlocks.push(block);
          continue;
        }
      }

      const hasCompleteOptions = Object.keys(current.options).length === 4;
      const hasCompleteTfTable =
        current.isTrueFalse && current.statements.length > 0;
      const looksLikeNewPassageBoundary =
        hasImg ||
        isPassageStarterLine(line) ||
        isBoldHeadingDivider(block, line) ||
        /^h[1-4]$/.test(block.tag) ||
        (hasCompleteOptions &&
          (line.length > 160 || /[.!?]\s+[A-Z]/.test(line)));

      if (
        hasCompleteTfTable ||
        (hasCompleteOptions &&
          (lastOptionLetter === null || looksLikeNewPassageBoundary))
      ) {
        pushCurrent();
        pendingPassageBlocks.push(block);
        continue;
      }

      if (lastOptionLetter) {
        current.options[lastOptionLetter] =
          `${current.options[lastOptionLetter] || ''} ${line}`.trim();
        current.optionsHtml[lastOptionLetter] = sanitizeHtmlFragment(
          `${current.optionsHtml[lastOptionLetter] || ''} ${block.html}`.trim()
        );
      } else {
        current.questionBlocks.push(block);
      }
    } else {
      // Unattached reading passage, heading, or image before Question 1 or between question groups
      pendingPassageBlocks.push(block);
    }
  }

  pushCurrent();

  const questions: CbtQuestion[] = [];
  const missingKeyQuestionIds: string[] = [];
  const now = new Date().toISOString();

  drafts.forEach((draft, idx) => {
    const num = Number(draft.numberLabel) || idx + 1;

    // Prepend any matching shared stimuli targeting this question number
    const matchedStimuli = rangedStimuli.filter((sg) => sg.targets.has(num));
    const combinedBlocks: DocBlock[] = [
      ...matchedStimuli.flatMap((sg) => sg.blocks),
      ...draft.questionBlocks,
    ];

    const { plain: qText, html: qHtml } = buildHtmlFromBlocks(combinedBlocks);
    if (!qText && !qHtml) {
      warnings.push(`Soal nomor ${draft.numberLabel} dilewati karena teks soal kosong.`);
      return;
    }

    const qId = `q-word-${Date.now()}-${questions.length}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;

    // True/False Table question
    if (draft.isTrueFalse && draft.statements.length > 0) {
      const bottomTfMap = answerKeyTfMap.get(num);
      let anyMissingTf = false;

      const finalStatements: TrueFalseStatement[] = draft.statements.map(
        (stmt, rowIdx) => {
          const withFlag = stmt as TrueFalseStatement & { _unmarked?: boolean };
          let answer = stmt.correctAnswer;
          if (bottomTfMap?.[rowIdx]) {
            answer = bottomTfMap[rowIdx];
          } else if (withFlag._unmarked) {
            anyMissingTf = true;
          }
          const cleanStmt: TrueFalseStatement = {
            label: stmt.label,
            text: stmt.text,
            correctAnswer: answer,
          };
          if (stmt.textHtml) {
            cleanStmt.textHtml = stmt.textHtml;
          }
          return cleanStmt;
        }
      );

      if (anyMissingTf) {
        missingKeyQuestionIds.push(qId);
        warnings.push(
          `Kunci Benar/Salah soal nomor ${draft.numberLabel} belum terdeteksi di file. Silakan periksa pada pratinjau sebelum menyimpan.`
        );
      }

      const tfQuestion: CbtQuestion = {
        id: qId,
        level: resolvedLevel,
        subject: draft.subject.slice(0, 80),
        question: (qText || 'Tentukan benar atau salah setiap pernyataan.').slice(
          0,
          2000
        ),
        questionType: 'true_false_table',
        options: ['Benar', 'Salah', '-', '-'],
        correctAnswer: 'A',
        statements: finalStatements.slice(0, 6),
        orderIndex: questions.length,
        updatedAt: now,
      };
      if (qHtml) tfQuestion.questionHtml = qHtml;

      questions.push(tfQuestion);
      return;
    }

    // Multiple choice / Multiple response question
    const optA = draft.options.A?.trim() || '';
    const optB = draft.options.B?.trim() || '';
    const optC = draft.options.C?.trim() || '';
    const optD = draft.options.D?.trim() || '';

    if (!optA || !optB || !optC || !optD) {
      warnings.push(
        `Bagian nomor ${draft.numberLabel} dilewati karena tidak memiliki opsi A–D lengkap atau tabel Benar/Salah.`
      );
      return;
    }

    const mappedKeys = answerKeyLettersMap.get(num) ?? [];
    const combinedKeys = OPTION_LETTERS.filter(
      (l) => draft.correctAnswers.includes(l) || mappedKeys.includes(l)
    );
    const hasMissingKey = combinedKeys.length === 0 && !draft.correctAnswer;
    const finalAnswer: OptionLetter =
      combinedKeys[0] || draft.correctAnswer || mappedKeys[0] || 'A';
    const isComplex = draft.isComplex || combinedKeys.length > 1;

    if (hasMissingKey) {
      missingKeyQuestionIds.push(qId);
      warnings.push(
        `Kunci jawaban soal nomor ${draft.numberLabel} belum terdeteksi di file (disetel sementara ke A). Anda dapat memilih kunci pada pratinjau.`
      );
    }

    const optHtmlList: [string, string, string, string] = [
      (draft.optionsHtml.A || optA).slice(0, MAX_OPTION_HTML_CHARS),
      (draft.optionsHtml.B || optB).slice(0, MAX_OPTION_HTML_CHARS),
      (draft.optionsHtml.C || optC).slice(0, MAX_OPTION_HTML_CHARS),
      (draft.optionsHtml.D || optD).slice(0, MAX_OPTION_HTML_CHARS),
    ];

    const baseQuestion: CbtQuestion = {
      id: qId,
      level: resolvedLevel,
      subject: draft.subject.slice(0, 80),
      question: qText.slice(0, 2000),
      questionType: isComplex ? 'multiple_response' : 'multiple_choice',
      options: [
        optA.slice(0, 500),
        optB.slice(0, 500),
        optC.slice(0, 500),
        optD.slice(0, 500),
      ],
      correctAnswer: finalAnswer,
      orderIndex: questions.length,
      updatedAt: now,
    };

    if (qHtml) {
      baseQuestion.questionHtml = qHtml;
    }
    if (optHtmlList.some((h) => hasRichFormatting(h))) {
      baseQuestion.optionsHtml = optHtmlList;
    }
    if (isComplex) {
      baseQuestion.correctAnswers =
        combinedKeys.length > 0 ? combinedKeys : [finalAnswer];
    }

    questions.push(baseQuestion);
  });

  const finalDetectedSubject =
    autoDetectedSubject ||
    questions.find((q) => q.subject.trim())?.subject ||
    undefined;

  return {
    questions,
    warnings,
    missingKeyQuestionIds,
    detectedSubject: finalDetectedSubject,
    detectedLevel: autoDetectedLevel,
    hasExplicitSubjectTags,
  };
}

export async function downloadWordTemplate(): Promise<void> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            text: 'Template Soal Ujian CBT SD/MI',
            heading: HeadingLevel.HEADING_1,
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Petunjuk: Upload file Word langsung seperti naskah soal asli (Pilihan Ganda, Pilihan Ganda Kompleks, Tabel Benar–Salah, maupun stimulus tabel/gambar). Kunci dapat ditulis per soal (Kunci: B) atau di bagian "Kunci jawaban dan pembahasan" di akhir dokumen.',
                italics: true,
              }),
            ],
          }),
          new Paragraph({ text: '' }),
          new Paragraph({ text: 'Mapel: Matematika' }),
          new Paragraph({ text: '1. Hasil dari 125 + 75 adalah ...' }),
          new Paragraph({ text: 'A. 190' }),
          new Paragraph({ text: 'B. 200' }),
          new Paragraph({ text: 'C. 210' }),
          new Paragraph({ text: 'D. 220' }),
          new Paragraph({ text: 'Kunci: B' }),
          new Paragraph({ text: '' }),
          new Paragraph({
            text: '2. Bilangan yang nilainya sama dengan 3/5 adalah ....',
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Pilihan ganda kompleks — pilih semua jawaban yang benar.',
                italics: true,
              }),
            ],
          }),
          new Paragraph({ text: '□ A. 0,6' }),
          new Paragraph({ text: '□ B. 35%' }),
          new Paragraph({ text: '□ C. 60%' }),
          new Paragraph({ text: '□ D. 6/10' }),
          new Paragraph({ text: 'Kunci: A, C, D' }),
          new Paragraph({ text: '' }),
          new Paragraph({ text: 'Mapel: Bahasa Indonesia' }),
          new Paragraph({
            text: '3. Lawan kata (antonim) dari kata "hemat" adalah ...',
          }),
          new Paragraph({ text: 'A. Irit' }),
          new Paragraph({ text: 'B. Rajin' }),
          new Paragraph({ text: 'C. Boros' }),
          new Paragraph({ text: 'D. Cermat' }),
          new Paragraph({ text: 'Kunci: C' }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', 'template-soal-cbt-sd.docx');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
