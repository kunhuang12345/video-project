export function highlightText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  if (q.length < 2) return text;

  const needle = q.toLowerCase();
  const hay = text.toLowerCase();

  let i = 0;
  let match = hay.indexOf(needle, i);
  if (match === -1) return text;

  const out: React.ReactNode[] = [];
  while (match !== -1) {
    if (match > i) out.push(text.slice(i, match));

    const end = match + q.length;
    out.push(
      <mark
        // eslint-disable-next-line react/no-array-index-key
        key={`${match}-${end}`}
        className="rounded bg-accent/20 px-0.5 text-foreground"
      >
        {text.slice(match, end)}
      </mark>,
    );

    i = end;
    match = hay.indexOf(needle, i);
  }

  if (i < text.length) out.push(text.slice(i));
  return out;
}

