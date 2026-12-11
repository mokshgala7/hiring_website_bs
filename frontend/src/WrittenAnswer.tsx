import { useEffect, useRef, type PointerEvent } from "react";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { List, ListOrdered, Table2, Undo2, Redo2, RemoveFormatting } from "lucide-react";
import type { Q } from "./api";

export type Sketch = [number, number][][];
const extensions = [
  StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    heading: false,
    horizontalRule: false,
    link: false,
    strike: false,
    trailingNode: false,
    dropcursor: false,
  }),
  TableKit.configure({ table: { resizable: false } }),
];
const empty: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

const answerAttributes = {
  role: "textbox",
  "aria-label": "Written response",
  "aria-multiline": "true",
  spellcheck: "false",
  autocomplete: "off",
  autocorrect: "off",
  writingsuggestions: "false",
};

function plainText(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  const separator = node.type === "paragraph" ? "" : " ";
  return (node.content ?? []).map(plainText).join(separator);
}

function SketchPad({
  value, onChange, disabled = false,
}: {
  value: Sketch;
  onChange?: (value: Sketch) => void;
  disabled?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useRef<{ pointer: number; points: Sketch[number] } | null>(null);
  function draw(strokes: Sketch) {
    const surface = canvas.current;
    const context = surface?.getContext("2d");
    if (!surface || !context) return;
    const { width, height } = surface;
    context.clearRect(0, 0, width, height);
    context.strokeStyle = context.fillStyle = "#111";
    context.lineWidth = 3;
    context.lineCap = context.lineJoin = "round";
    for (const stroke of strokes) {
      context.beginPath();
      stroke.forEach(([x, y], index) => {
        const point: [number, number] = [x * width / 1000, y * height / 1000];
        if (!index) {
          context.moveTo(...point);
          context.lineTo(point[0] + 0.01, point[1]);
        } else context.lineTo(...point);
      });
      context.stroke();
    }
  }
  useEffect(() => draw(value), [value]);
  useEffect(() => {
    if (disabled) {
      active.current = null;
      draw(value);
    }
  }, [disabled, value]);
  function point(event: PointerEvent<HTMLCanvasElement>): [number, number] {
    const bounds = event.currentTarget.getBoundingClientRect();
    const scale = (offset: number, size: number) =>
      Math.round(1000 * Math.max(0, Math.min(1, offset / size)));
    return [scale(event.clientX - bounds.left, bounds.width), scale(event.clientY - bounds.top, bounds.height)];
  }
  function complete(event: PointerEvent<HTMLCanvasElement>) {
    const stroke = active.current;
    if (!stroke || stroke.pointer !== event.pointerId) return;
    active.current = null;
    if (!disabled) onChange?.([...value, stroke.points]);
  }
  return (
    <div className="written-sketch">
      <canvas
        aria-label={onChange ? "Draw a sketch" : "Candidate sketch"}
        role="img"
        ref={canvas}
        width={720}
        height={360}
        onPointerDown={(event) => {
          if (disabled || !onChange || active.current || event.button !== 0 || value.length >= 24) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          active.current = { pointer: event.pointerId, points: [point(event)] };
          draw([...value, active.current.points]);
        }}
        onPointerMove={(event) => {
          const stroke = active.current;
          if (disabled || !stroke || stroke.pointer !== event.pointerId || stroke.points.length >= 240) return;
          stroke.points.push(point(event));
          draw([...value, stroke.points]);
        }}
        onPointerUp={complete}
        onLostPointerCapture={complete}
      />
      {onChange && (
        <div className="actions">
          <button type="button" className="secondary" disabled={disabled || !value.length} onClick={() => onChange(value.slice(0, -1))}>Undo stroke</button>
          <button type="button" className="secondary" disabled={disabled || !value.length} onClick={() => onChange([])}>Clear sketch</button>
          {value.length >= 24 && <span>Sketch is full. Undo a stroke to continue.</span>}
        </div>
      )}
    </div>
  );
}

const tools = [
  { label: "Bold", text: "B", mark: "bold", run: (editor: Editor) => editor.chain().focus().toggleBold().run() },
  { label: "Italic", text: "I", mark: "italic", run: (editor: Editor) => editor.chain().focus().toggleItalic().run() },
  { label: "Underline", text: "U", mark: "underline", run: (editor: Editor) => editor.chain().focus().toggleUnderline().run() },
  { label: "Bullet list", icon: List, mark: "bulletList", run: (editor: Editor) => editor.chain().focus().toggleBulletList().run() },
  { label: "Numbered list", icon: ListOrdered, mark: "orderedList", run: (editor: Editor) => editor.chain().focus().toggleOrderedList().run() },
  { label: "Insert table", icon: Table2, run: (editor: Editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { label: "Undo", icon: Undo2, run: (editor: Editor) => editor.chain().focus().undo().run() },
  { label: "Redo", icon: Redo2, run: (editor: Editor) => editor.chain().focus().redo().run() },
  { label: "Clear formatting", icon: RemoveFormatting, run: (editor: Editor) => editor.chain().focus().unsetAllMarks().clearNodes().run() },
];

export function WrittenAnswer({
  question, disabled, edit, minimum, maximum,
}: {
  question: Q;
  disabled: boolean;
  edit: (patch: Partial<Q>) => void;
  minimum: number;
  maximum: number;
}) {
  const editor = useEditor({
    extensions,
    content: question.document ?? empty,
    editable: !disabled,
    editorProps: {
      attributes: { ...answerAttributes, "aria-disabled": String(disabled) },
      handleDOMEvents: {
        paste: (_view, event) => {
          event.preventDefault();
          return true;
        },
        drop: (_view, event) => {
          event.preventDefault();
          return true;
        },
        beforeinput: (_view, event) => {
          if (event.inputType.startsWith("insertFromPaste") || event.inputType === "insertFromDrop") {
            event.preventDefault();
            return true;
          }
          return false;
        },
      },
    },
    onUpdate: ({ editor }) => {
      const document = editor.getJSON();
      edit({ document, answer: plainText(document).trim() });
    },
  });
  useEffect(() => {
    if (editor) {
      editor.setEditable(!disabled, false);
      editor.setOptions({
        editorProps: {
          ...editor.options.editorProps,
          attributes: { ...answerAttributes, "aria-disabled": String(disabled) },
        },
      });
    }
  }, [editor, disabled]);
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      marks: tools.map(({ mark }) => mark ? editor?.isActive(mark) : undefined),
      inTable: editor?.isActive("table"),
    }),
  });
  const words = (question.document ? plainText(question.document) : question.answer)
    .split(/\s+/u).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;
  const status = words < minimum ? "Below the recommended word count."
    : words > maximum ? "Above the recommended word count."
    : "Within the expected word count.";
  return (
    <div className="written-answer">
      <div className="written-toolbar" aria-label="Answer formatting">
        {tools.map(({ label, text, icon: Icon, run }, index) => (
          <button
            key={label} type="button" className="secondary" title={label}
            aria-label={label} aria-pressed={active?.marks[index]} disabled={disabled || !editor || (label === "Insert table" && active?.inTable)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => { if (editor) run(editor); }}
          >{Icon ? <Icon size={16} aria-hidden="true" /> : text}</button>
        ))}
      </div>
      <EditorContent editor={editor} />
      <p className="written-count">Word count: {words} / {minimum}–{maximum} words. {status}</p>
      <details>
        <summary>Add a sketch (optional)</summary>
        <SketchPad value={question.sketch ?? []} disabled={disabled} onChange={(sketch) => edit({ sketch })} />
      </details>
    </div>
  );
}

export function FormattedResponse({ document, sketch }: { document: JSONContent; sketch?: Sketch }) {
  const editor = useEditor({ extensions, content: document, editable: false }, [document]);
  return (
    <div className="written-review">
      <EditorContent editor={editor} />
      {!!sketch?.length && <SketchPad value={sketch} />}
    </div>
  );
}
