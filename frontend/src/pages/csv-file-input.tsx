import { useId, useState } from "react";
import { run } from "./app-controls";

export function CsvFileInput({
  label,
  disabled,
  onFile,
  hint,
  className = "",
}: {
  label: string;
  disabled: boolean;
  onFile: (file: File) => Promise<unknown>;
  hint?: string;
  className?: string;
}) {
  const id = useId();
  const [isDragging, setDragging] = useState(false);
  const [multipleFiles, setMultipleFiles] = useState(false);

  function selectFiles(files: FileList | null) {
    if (disabled || !files?.length) return;
    setMultipleFiles(files.length > 1);
    const file = files[0];
    if (files.length === 1 && file) run(() => onFile(file));
  }

  return (
    <div className={className}>
      <label
        className="csv-dropzone"
        data-dragging={isDragging && !disabled ? "" : undefined}
        onDragOver={(event) => {
          event.preventDefault();
          const canDrop =
            !disabled && event.dataTransfer.types.includes("Files");
          event.dataTransfer.dropEffect = canDrop ? "copy" : "none";
          setDragging(canDrop);
        }}
        onDragLeave={(event) => {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          selectFiles(event.dataTransfer.files);
        }}
      >
        <span id={id}>{label}</span>
        <input
          type="file"
          accept=".csv,text/csv"
          aria-labelledby={id}
          aria-describedby={`${id}-hint`}
          disabled={disabled}
          onChange={(event) => {
            selectFiles(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
        <span className="form-hint" id={`${id}-hint`}>
          Перетащите сюда один CSV-файл.{hint && ` ${hint}`}
        </span>
      </label>
      {multipleFiles && (
        <p role="alert" className="alert alert--error">
          Загрузите один CSV-файл за раз.
        </p>
      )}
    </div>
  );
}
