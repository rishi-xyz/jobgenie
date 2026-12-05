import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import type { Options as SanitizeSchema } from "rehype-sanitize";
import type { PluggableList } from "unified";

/**
 * Sanitisation for rendered markdown.
 *
 * Every markdown surface in this app renders **model output**, and cover-letter
 * and resume content is round-tripped through the database first. Both were
 * handed to `@uiw/react-md-editor` with no sanitisation at all, which allows
 * raw HTML — so a prompt-injected `<img src=x onerror=...>` in a job
 * description could end up executing in the author's own browser.
 *
 * `defaultSchema` from hast-util-sanitize is GitHub's allow-list: it keeps
 * ordinary markdown output and drops scripts, event handlers, iframes, forms
 * and `javascript:` URLs.
 */
export const markdownSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    // Allow the syntax-highlight class names the editor's own renderer emits,
    // which the default schema would otherwise strip from code blocks.
    code: [...(defaultSchema.attributes?.code ?? []), ["className", /^language-./]],
    span: [...(defaultSchema.attributes?.span ?? []), ["className", /^hljs-./]],
  },
  // Only http(s) and mailto links survive; javascript: and data: do not.
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto"],
    src: ["http", "https"],
  },
};

/**
 * Drop-in `previewOptions` for `@uiw/react-md-editor`, whose preview pane is
 * what actually renders the markdown.
 *
 * A factory rather than a shared constant: the editor's prop type is a mutable
 * `Pluggable[]`, so handing every call site the same frozen array would either
 * fail to typecheck or let one renderer mutate another's config.
 */
export function markdownPreviewOptions(): { rehypePlugins: PluggableList } {
  return { rehypePlugins: [[rehypeSanitize, markdownSanitizeSchema]] };
}
