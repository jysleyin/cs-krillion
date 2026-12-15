import type { RevealedPrompt } from "@/lib/play/progress";

interface PromptCardProps {
  prompt: RevealedPrompt;
  number: number;
  total: number;
}

export function PromptCard({ prompt, number, total }: PromptCardProps) {
  return (
    <section aria-labelledby="prompt-text" className="border-2 border-panel-border bg-panel p-4">
      <p className="flex justify-between font-pixel text-xs text-ink-muted">
        <span>
          Prompt {number} of {total}
        </span>
        <span>{prompt.category}</span>
      </p>
      <h2 id="prompt-text" className="mt-3 font-pixel text-xl leading-snug text-ink">
        {prompt.text}
      </h2>
    </section>
  );
}
