import {
  privacyIntro,
  privacySections,
} from "../../packages/domain/privacy-content";
// Only shared, first-party privacy content enters this renderer. Escape before markup.
export function privacyHtml(escape: (value: string) => string) {
  const inline = (text: string) =>
    escape(text).replace(/\[([^\]]+)\]\((\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  return (
    `<p>${escape(privacyIntro)}</p>` +
    privacySections
      .map(
        (section) =>
          `<section id="${section.id}"><h2>${escape(section.title)}</h2>` +
          section.body
            .split("\n\n")
            .map((block) => {
              if (block.startsWith("|")) {
                const rows = block
                  .split("\n")
                  .filter((row) => !row.includes("---"))
                  .map((row) =>
                    row
                      .split("|")
                      .slice(1, -1)
                      .map((cell) => cell.trim()),
                  );
                return `<table><thead><tr>${rows[0].map((cell) => `<th scope="col">${escape(cell)}</th>`).join("")}</tr></thead><tbody>${rows
                  .slice(1)
                  .map(
                    (row) =>
                      `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`,
                  )
                  .join("")}</tbody></table>`;
              }
              if (block.startsWith("- "))
                return `<ul>${block
                  .split("\n")
                  .map((item) => `<li>${escape(item.slice(2))}</li>`)
                  .join("")}</ul>`;
              return `<p>${inline(block)}</p>`;
            })
            .join("") +
          "</section>",
      )
      .join("")
  );
}
