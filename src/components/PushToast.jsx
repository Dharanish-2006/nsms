import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

/** An alert that arrives while the Android app is open (the system shows no pop-up then). */
export function PushToast() {
  const [note, setNote] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onPush = (e) => setNote(e.detail);
    window.addEventListener("nsms:push", onPush);
    return () => window.removeEventListener("nsms:push", onPush);
  }, []);

  useEffect(() => {
    if (!note) return undefined;
    const id = setTimeout(() => setNote(null), 8000);
    return () => clearTimeout(id);
  }, [note]);

  if (!note) return null;
  return (
    <button
      type="button"
      className="push-toast"
      role="alert"
      onClick={() => {
        setNote(null);
        navigate("/alerts");
      }}
    >
      <strong>{note.title}</strong>
      {note.body && <span>{note.body}</span>}
    </button>
  );
}
