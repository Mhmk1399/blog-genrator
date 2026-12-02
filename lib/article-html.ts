import sanitizeHtml from "sanitize-html";

// Treat model output and previously saved drafts as untrusted HTML.
export function sanitizeArticleHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, "article", "section"],
    allowedAttributes: { a: ["href", "title"], section: ["id"], h2: ["id"], h3: ["id"], h4: ["id"] },
    allowedSchemes: ["https", "http", "mailto"],
    allowProtocolRelative: false,
  });
}
