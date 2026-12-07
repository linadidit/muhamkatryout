import * as mammoth from 'mammoth';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import {
  OPTION_LETTERS,
  type CbtQuestion,
  type OptionLetter,
} from '../types/cbt';

export interface ParsedWordResult {
  questions: CbtQuestion[];
  warnings: string[];
}

function normalizeAnswerLetter(raw: string): OptionLetter | null {
  const clean = raw.trim().toUpperCase();
  if (clean === 'A' || clean === 'B' || clean === 'C' || clean === 'D') {
    return clean;
  }
  return null;
}

function cleanOptionText(text: string): { text: string; markedCorrect: boolean } {
  let cleaned = text.trim();
  let markedCorrect = false;

  if (cleaned.startsWith('*')) {
    markedCorrect = true;
    cleaned = cleaned.slice(1).trim();
  }
  if (/\*$/.test(cleaned)) {
    markedCorrect = true;
    cleaned = cleaned.replace(/\*+$/, '').trim();
  }
  if (/\((benar|kunci)\)$/i.test(cleaned)) {
    markedCorrect = true;
    cleaned = cleaned.replace(/\((benar|kunci)\)$/i, '').trim();
  }

  return { text: cleaned, markedCorrect };
}

function parseTableRows(
  doc: globalThis.Document,
  defaultSubject: string
): CbtQuestion[] | null {
  const tables = Array.from(doc.querySelectorAll('table'));
  if (tables.length === 0) return null;

  const parsed: CbtQuestion[] = [];
  const now = new Date().toISOString();

  for (const table of tables) {
    const rows = Array.from(table.querySelectorAll('tr'));
    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('th, td')).map((cell) =>
        (cell.textContent || '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length < 6) continue;

      // Skip header row
      const joinedHeader = cells.join(' ').toLowerCase();
      if (
        joinedHeader.includes('pertanyaan') &&
        (joinedHeader.includes('kunci') || joinedHeader.includes('opsi a'))
      ) {
        continue;
      }

      // Support:
      // 6 cols: [Pertanyaan, A, B, C, D, Kunci]
      // 7 cols: [No, Pertanyaan, A, B, C, D, Kunci] OR [Mapel, Pertanyaan, A, B, C, D, Kunci]
      // 8 cols: [No, Mapel, Pertanyaan, A, B, C, D, Kunci]
      let subject = defaultSubject;
      let questionText = '';
      let optA = '';
      let optB = '';
      let optC = '';
      let optD = '';
      let keyRaw = '';

      if (cells.length === 6) {
        [questionText, optA, optB, optC, optD, keyRaw] = cells;
      } else if (cells.length === 7) {
        const firstIsNum = /^\d+\.?$/.test(cells[0]);
        if (firstIsNum) {
          [, questionText, optA, optB, optC, optD, keyRaw] = cells;
        } else {
          [subject, questionText, optA, optB, optC, optD, keyRaw] = cells;
        }
      } else {
        [, subject, questionText, optA, optB, optC, optD, keyRaw] = cells;
      }

      const key = normalizeAnswerLetter(keyRaw.replace(/[^A-Za-z]/g, '').slice(0, 1));
      if (
        questionText &&
        optA &&
        optB &&
        optC &&
        optD &&
        key
      ) {
        parsed.push({
          id: `q-word-${Date.now()}-${parsed.length}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          subject: (subject || defaultSubject).slice(0, 80),
          question: questionText.slice(0, 2000),
          options: [
            optA.slice(0, 500),
            optB.slice(0, 500),
            optC.slice(0, 500),
            optD.slice(0, 500),
          ],
          correctAnswer: key,
          orderIndex: parsed.length,
          updatedAt: now,
        });
      }
    }
  }

  return parsed.length > 0 ? parsed : null;
}

function htmlToStructuredLines(html: string): string[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const lines: string[] = [];

  function walk(node: Node, listDepth = 0): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent || '').trim();
      if (txt) lines.push(txt);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'ol' || tag === 'ul') {
      const listItems = Array.from(el.children).filter(
        (c) => c.tagName.toLowerCase() === 'li'
      );
      const listType = el.getAttribute('type') || '';
      const isOptionList =
        listDepth > 0 ||
        listType === 'A' ||
        listType === 'a' ||
        (listItems.length === 4 &&
          listItems.every((li) => !li.querySelector('ol, ul')));

      listItems.forEach((li, idx) => {
        const prefix = isOptionList
          ? `${OPTION_LETTERS[idx] ?? ''}. `
          : `${idx + 1}. `;

        const hasNestedList = Boolean(li.querySelector('ol, ul'));
        if (!hasNestedList) {
          const text = (li.textContent || '').replace(/\s+/g, ' ').trim();
          if (text) {
            const alreadyPrefixed =
              /^(?:\d+[.)]|[A-Da-d][.)]|kunci|jawaban|mapel)/i.test(text);
            lines.push(alreadyPrefixed ? text : `${prefix}${text}`);
          }
        } else {
          // Extract direct text/paragraphs before nested list
          const childNodes = Array.from(li.childNodes);
          let firstTextAdded = false;
          for (const child of childNodes) {
            if (
              child.nodeType === Node.ELEMENT_NODE &&
              ['ol', 'ul'].includes((child as HTMLElement).tagName.toLowerCase())
            ) {
              walk(child, listDepth + 1);
            } else {
              const txt = (child.textContent || '').replace(/\s+/g, ' ').trim();
              if (txt) {
                if (!firstTextAdded) {
                  const alreadyPrefixed = /^(?:\d+[.)]|soal\s+\d+)/i.test(txt);
                  lines.push(alreadyPrefixed ? txt : `${prefix}${txt}`);
                  firstTextAdded = true;
                } else {
                  lines.push(txt);
                }
              }
            }
          }
        }
      });
      return;
    }

    if (['p', 'h1', 'h2', 'h3', 'h4', 'div', 'li'].includes(tag)) {
      const hasBlockChildren = Array.from(el.children).some((c) =>
        ['p', 'ol', 'ul', 'div', 'table', 'h1', 'h2', 'h3', 'h4'].includes(
          c.tagName.toLowerCase()
        )
      );
      if (!hasBlockChildren) {
        // Handle <br> splits inside a single paragraph
        const rawHtml = el.innerHTML.replace(/<br\s*\/?>/gi, '\n');
        const temp = document.createElement('div');
        temp.innerHTML = rawHtml;
        const parts = (temp.textContent || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        lines.push(...parts);
        return;
      }
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child, listDepth);
    }
  }

  walk(doc.body, 0);
  return lines;
}

interface DraftQuestion {
  numberLabel: string;
  subject: string;
  isComplex: boolean;
  questionParts: string[];
  options: Partial<Record<OptionLetter, string>>;
  correctAnswer?: OptionLetter;
  correctAnswers: OptionLetter[];
}

function extractAnswerLetters(raw: string): OptionLetter[] {
  const matches = Array.from(raw.toUpperCase().matchAll(/\b([A-D])\b/g)).map(
    (m) => m[1] as OptionLetter
  );
  return OPTION_LETTERS.filter((l) => matches.includes(l));
}

export async function parseQuestionsFromWordFile(
  file: File,
  defaultSubject: string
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
  const { value: html } = await convertToHtmlFn({ arrayBuffer });

  const parser = new DOMParser();
  const htmlDoc = parser.parseFromString(html, 'text/html');

  // 1. Check if the document uses a structured table format first
  const tableQuestions = parseTableRows(htmlDoc, defaultSubject);
  if (tableQuestions && tableQuestions.length > 0) {
    return { questions: tableQuestions, warnings: [] };
  }

  // 2. Otherwise parse structured text / Word lists
  const lines = htmlToStructuredLines(html);
  const warnings: string[] = [];
  const drafts: DraftQuestion[] = [];
  const answerKeyMap = new Map<number, OptionLetter[]>();

  let currentSubject = defaultSubject.trim() || 'Matematika';
  let current: DraftQuestion | null = null;
  let lastOptionLetter: OptionLetter | null = null;
  let inAnswerKeySection = false;

  const pushCurrent = () => {
    if (current) {
      drafts.push(current);
      current = null;
      lastOptionLetter = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;

    // Detect Mapel / Mata Pelajaran header
    const subjectMatch = line.match(
      /^(?:mata\s*pelajaran|mapel)\s*[:=-]\s*(.+)$/i
    );
    if (subjectMatch) {
      currentSubject = subjectMatch[1].trim().slice(0, 80) || currentSubject;
      continue;
    }

    // Detect standalone Answer Key section header at bottom
    if (/^(?:kunci\s*jawaban|daftar\s*kunci)\s*[:=-]?$/i.test(line)) {
      pushCurrent();
      inAnswerKeySection = true;
      continue;
    }

    if (inAnswerKeySection) {
      // Parse pairs like "1. B  2. C" or "4. A, C, D"
      const keyPairs = Array.from(
        line.matchAll(/(\d+)\s*[.):-]?\s*([A-Da-d](?:\s*[,;&dan\s]+\s*[A-Da-d])*)/gi)
      );
      for (const m of keyPairs) {
        const qNum = Number(m[1]);
        const letters = extractAnswerLetters(m[2]);
        if (qNum > 0 && letters.length > 0) {
          answerKeyMap.set(qNum, letters);
        }
      }
      continue;
    }

    // Detect Pilihan Ganda Kompleks instruction line
    if (
      current &&
      /pilihan\s*ganda\s*kompleks/i.test(line) &&
      line.length <= 140
    ) {
      current.isComplex = true;
      continue;
    }

    // Detect per-question answer key line: "Kunci: B" or "Kunci: A, C, D"
    const keyLineMatch = line.match(
      /^(?:kunci\s*jawaban|kunci|jawaban|kj)\s*[:=-]\s*(.+)$/i
    );
    if (keyLineMatch && current) {
      const letters = extractAnswerLetters(keyLineMatch[1]);
      if (letters.length > 0) {
        current.correctAnswer = letters[0];
        current.correctAnswers = letters;
        if (letters.length > 1) {
          current.isComplex = true;
        }
      }
      lastOptionLetter = null;
      continue;
    }

    // Strip optional leading checkbox symbols like "□ ", "☐ ", "☑ ", "[ ] "
    const checkboxChecked = /^(?:[☑✓✔]|\[\s*[xX]\s*\])/.test(line);
    const lineWithoutBox = line
      .replace(/^(?:[□☐☑✓✔]|\[\s*[xX ]?\s*\])\s*/, '')
      .trim();
    if (/^(?:[□☐☑✓✔])/.test(line) && current) {
      current.isComplex = true;
    }

    // Detect inline multiple options on the same line, e.g. "A. 10   B. 20"
    const multiOptMatches = Array.from(
      lineWithoutBox.matchAll(
        /(?:^|\s)(\*?\s*[A-Da-d][.)]\s+)(.+?)(?=(?:\s+\*?\s*[A-Da-d][.)]\s+)|$)/g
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

    // Detect single option line: "A. ..." or "□ A. ..." or "*A. ..."
    const singleOptMatch = lineWithoutBox.match(
      /^(\*?)\s*([A-Da-d])[.)]\s+(.+)$/
    );
    if (singleOptMatch && current) {
      const hasStarPrefix = singleOptMatch[1] === '*' || checkboxChecked;
      const letter = normalizeAnswerLetter(singleOptMatch[2]);
      if (letter) {
        const cleaned = cleanOptionText(singleOptMatch[3]);
        current.options[letter] = cleaned.text;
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

    // Detect new question start: "1. ..." / "1) ..." / "Soal 1: ..." / "No. 1 ..."
    const qStartMatch = line.match(
      /^(?:(?:soal|no\.?)\s*)?(\d+)\s*[.):-]\s*(.+)$/i
    );
    if (qStartMatch) {
      pushCurrent();
      current = {
        numberLabel: qStartMatch[1],
        subject: currentSubject,
        isComplex: false,
        questionParts: [qStartMatch[2].trim()],
        options: {},
        correctAnswers: [],
      };
      continue;
    }

    // Continuation line
    if (current) {
      if (lastOptionLetter) {
        current.options[lastOptionLetter] =
          `${current.options[lastOptionLetter] || ''} ${line}`.trim();
      } else {
        current.questionParts.push(line);
      }
    }
  }

  pushCurrent();

  const questions: CbtQuestion[] = [];
  const now = new Date().toISOString();

  drafts.forEach((draft, idx) => {
    const num = Number(draft.numberLabel) || idx + 1;
    const mappedKeys = answerKeyMap.get(num) ?? [];
    const combinedKeys = OPTION_LETTERS.filter(
      (l) => draft.correctAnswers.includes(l) || mappedKeys.includes(l)
    );
    const finalAnswer =
      combinedKeys[0] || draft.correctAnswer || mappedKeys[0];
    const isComplex = draft.isComplex || combinedKeys.length > 1;
    const qText = draft.questionParts.join(' ').trim();
    const optA = draft.options.A?.trim() || '';
    const optB = draft.options.B?.trim() || '';
    const optC = draft.options.C?.trim() || '';
    const optD = draft.options.D?.trim() || '';

    if (!qText || !optA || !optB || !optC || !optD || !finalAnswer) {
      const missing: string[] = [];
      if (!qText) missing.push('teks soal');
      if (!optA || !optB || !optC || !optD) missing.push('opsi A–D lengkap');
      if (!finalAnswer) missing.push('kunci jawaban');
      warnings.push(
        `Soal nomor ${draft.numberLabel} dilewati karena belum memiliki ${missing.join(', ')}.`
      );
      return;
    }

    const baseQuestion: CbtQuestion = {
      id: `q-word-${Date.now()}-${questions.length}-${Math.random()
        .toString(36)
        .slice(2, 6)}`,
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

    if (isComplex) {
      baseQuestion.correctAnswers =
        combinedKeys.length > 0 ? combinedKeys : [finalAnswer];
    }

    questions.push(baseQuestion);
  });

  return { questions, warnings };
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
                text: 'Petunjuk: Tulis nomor soal, opsi A sampai D, dan Kunci di bawah setiap soal. Untuk Pilihan Ganda Kompleks, tuliskan petunjuk "Pilihan ganda kompleks — pilih semua jawaban yang benar." lalu isi Kunci dengan beberapa huruf (misalnya Kunci: A, C, D).',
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
