import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const atlasDirectory = path.resolve(scriptDirectory, "..");
const projectDirectory = path.resolve(atlasDirectory, "..");
const sourceName = "G12 Geography Vocabulary Handbook.md";
const sourcePath = path.join(projectDirectory, sourceName);
const outputDirectory = path.join(atlasDirectory, "src", "data", "generated");

function formatIssue(lineNumber, lessonNumber, message) {
  const lesson = lessonNumber === undefined ? "lesson unknown" : `Bài ${lessonNumber}`;
  return `${sourceName}:${lineNumber} (${lesson}): ${message}`;
}

const markdownEscapedPunctuation = new Set(Array.from("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"));

function unescapeMarkdownPunctuation(value) {
  let result = "";
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "\\" && markdownEscapedPunctuation.has(value[index + 1] ?? "")) {
      index += 1;
    }
    result += value[index];
  }
  return result;
}

function slugify(value) {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replaceAll("đ", "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseManuscript(source) {
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  const lessons = [];
  const errors = [];
  const lessonNumbers = new Set();
  const entryIds = new Map();
  const lessonHeading = /^## \*\*Bài (\d+) · (.+?)\*\*\s*$/;
  const entryHeading = /^✱ \*\*(.+?)\*\*\s+\/(.+?)\/\s+\*\((.+?)\)\*$/;

  let index = 0;
  let currentLesson;
  while (index < lines.length) {
    const line = lines[index];
    const lineNumber = index + 1;

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const lessonMatch = line.match(lessonHeading);
    if (lessonMatch) {
      const number = Number(lessonMatch[1]);
      const isStarred = lessonMatch[2].endsWith(" ★");
      const titleEn = unescapeMarkdownPunctuation(isStarred ? lessonMatch[2].slice(0, -2) : lessonMatch[2]);
      if (lessonNumbers.has(number)) {
        errors.push(formatIssue(lineNumber, number, `duplicate lesson number ${number}`));
      }
      lessonNumbers.add(number);
      currentLesson = { number, titleEn, titleVi: "", starred: isStarred, entries: [] };
      lessons.push(currentLesson);
      index += 1;

      while (index < lines.length && lines[index].trim() === "") index += 1;
      const titleViLine = lines[index];
      const titleViMatch = titleViLine?.match(/^\*(.+)\*$/);
      if (!titleViMatch) {
        errors.push(formatIssue(index + 1, number, "expected an italic Vietnamese lesson title"));
        continue;
      }
      currentLesson.titleVi = unescapeMarkdownPunctuation(titleViMatch[1]);
      index += 1;
      continue;
    }

    if (!currentLesson) {
      errors.push(formatIssue(lineNumber, undefined, `unknown non-blank fragment: ${line}`));
      index += 1;
      continue;
    }

    const entryMatch = line.match(entryHeading);
    if (!entryMatch) {
      errors.push(formatIssue(lineNumber, currentLesson.number, `unknown non-blank fragment: ${line}`));
      index += 1;
      continue;
    }

    const sourceEntryLine = lineNumber;
    const term = unescapeMarkdownPunctuation(entryMatch[1]);
    const ipa = entryMatch[2];
    const partOfSpeech = unescapeMarkdownPunctuation(entryMatch[3]);
    const id = `l${currentLesson.number}-${slugify(term)}`;
    const priorLine = entryIds.get(id);
    if (priorLine !== undefined) {
      errors.push(formatIssue(sourceEntryLine, currentLesson.number, `duplicate entry ID ${id}; first declared at line ${priorLine}`));
    } else {
      entryIds.set(id, sourceEntryLine);
    }
    index += 1;

    const record = { id, term, ipa, partOfSpeech };
    const expectedFields = [
      {
        key: "definitionEn",
        label: "definition",
        pattern: /^\*\*Definition:\*\* (.+)$/,
        getValue: (match) => unescapeMarkdownPunctuation(match[1]),
      },
      {
        key: "meaningVi",
        label: "Vietnamese meaning",
        pattern: /^→ \*(.*)\*$/,
        getValue: (match) => unescapeMarkdownPunctuation(match[1]),
      },
      {
        key: "exampleEn",
        label: "English example",
        pattern: /^\*\*Eg:\*\* (.+)$/,
        getValue: (match) => unescapeMarkdownPunctuation(match[1]),
      },
      {
        key: "exampleVi",
        label: "Vietnamese example translation",
        pattern: /^→ \*(.*)\*$/,
        getValue: (match) => unescapeMarkdownPunctuation(match[1]),
      },
    ];
    let complete = true;

    for (const field of expectedFields) {
      while (index < lines.length && lines[index].trim() === "") index += 1;
      const fieldLine = lines[index];
      const match = fieldLine?.match(field.pattern);
      if (!match) {
        errors.push(formatIssue(index + 1, currentLesson.number, `incomplete entry ${term}: expected ${field.label}`));
        complete = false;
        break;
      }
      record[field.key] = field.getValue(match);
      index += 1;
    }

    if (complete) {
      const orderedEntry = {
        id: record.id,
        term: record.term,
        ipa: record.ipa,
        partOfSpeech: record.partOfSpeech,
        definitionEn: record.definitionEn,
        meaningVi: record.meaningVi,
        exampleEn: record.exampleEn,
        exampleVi: record.exampleVi,
      };
      if (Object.values(orderedEntry).some((value) => typeof value !== "string" || value.trim() === "")) {
        errors.push(formatIssue(sourceEntryLine, currentLesson.number, `incomplete entry ${term}: one or more fields are empty`));
      }
      currentLesson.entries.push(orderedEntry);
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  return lessons;
}

function jsonFile(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

try {
  const sourceBuffer = await readFile(sourcePath);
  const source = sourceBuffer.toString("utf8");
  const lessons = parseManuscript(source);
  const lessonIndex = lessons.map(({ number, titleEn, titleVi, starred, entries }) => ({
    number,
    titleEn,
    titleVi,
    starred,
    entryCount: entries.length,
  }));
  const entryCount = lessons.reduce((total, lesson) => total + lesson.entries.length, 0);
  const manifest = {
    source: sourceName,
    sourceSha256: createHash("sha256").update(sourceBuffer).digest("hex"),
    lessonCount: lessons.length,
    entryCount,
    perLesson: lessons.map(({ number, entries }) => ({ number, entries: entries.length })),
  };

  await mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(path.join(outputDirectory, "lessons.json"), jsonFile(lessons), "utf8"),
    writeFile(path.join(outputDirectory, "lesson-index.json"), jsonFile(lessonIndex), "utf8"),
    writeFile(path.join(outputDirectory, "manifest.json"), jsonFile(manifest), "utf8"),
  ]);

  console.log(`Imported ${entryCount} entries across ${lessons.length} lessons from ${sourceName}.`);
  for (const lesson of lessonIndex) {
    console.log(`Bài ${lesson.number}: ${lesson.entryCount} entries`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
