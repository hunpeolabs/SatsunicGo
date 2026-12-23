import { Link } from "react-router-dom";
import "./privacy105.css";
import { privacySections as sections } from "../../../packages/domain/privacy-content";

function Paragraph({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, index) => {
        const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        return link ? (
          <Link key={index} to={link[2]}>
            {link[1]}
          </Link>
        ) : (
          part
        );
      })}
    </>
  );
}
function Content({ body }: { body: string }) {
  return (
    <>
      {body.split("\n\n").map((block, index) => {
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
          return (
            <div
              key={index}
              className="privacyData"
              role="table"
              aria-label="Thông tin và mục đích sử dụng"
            >
              <div className="privacyDataHead" role="row">
                {rows[0].map((cell) => (
                  <span key={cell} role="columnheader">
                    {cell}
                  </span>
                ))}
              </div>
              {rows.slice(1).map((row) => (
                <div key={row[0]} className="privacyDataRow" role="row">
                  <strong role="cell">{row[0]}</strong>
                  <span role="cell">{row[1]}</span>
                </div>
              ))}
            </div>
          );
        }
        if (block.startsWith("- "))
          return (
            <ul key={index}>
              {block.split("\n").map((item) => (
                <li key={item}>{item.slice(2)}</li>
              ))}
            </ul>
          );
        return (
          <p key={index}>
            <Paragraph text={block} />
          </p>
        );
      })}
    </>
  );
}
export function PrivacyPage() {
  return (
    <article className="page privacy105">
      <header>
        <span className="privacyEyebrow">Thông tin của bạn</span>
        <h1>Quyền riêng tư</h1>
        <p>
          Bạn có thể xem thông tin nào được dùng, vì sao cần dùng và cách gửi
          yêu cầu về dữ liệu của mình.
        </p>
      </header>
      <nav aria-label="Các mục quyền riêng tư">
        {sections.map((section) => (
          <a key={section.id} href={`#${section.id}`}>
            {section.title}
          </a>
        ))}
      </nav>
      <div className="privacySections">
        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-title`}
          >
            <h2 id={`${section.id}-title`}>{section.title}</h2>
            <Content body={section.body} />
          </section>
        ))}
      </div>
    </article>
  );
}
