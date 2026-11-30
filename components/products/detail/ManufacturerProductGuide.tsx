import Image from "next/image";
import type { GuidePhoto, GuideText, ManufacturerGuide } from "@/lib/catalog/manufacturer-guide";
import styles from "./ManufacturerProductGuide.module.css";

export default function ManufacturerProductGuide({ guide, lang, name, source, detailPhotos }: {
    guide: ManufacturerGuide; lang: keyof GuideText; name: string; source: string; detailPhotos: string[];
}) {
    function renderPhoto(photo: GuidePhoto) {
        // Product details already carry the deployed CDN URL for official visuals.
        const src = detailPhotos.find(url => url.endsWith(photo.src)) ?? photo.src;
        return <Image src={src} width={photo.width} height={photo.height}
            alt={photo.caption[lang]} sizes="(max-width: 700px) 94vw, 480px" className={styles.photo} />;
    }
    return (
        <article lang={lang} data-product-detail-copy="" data-manufacturer-guide={guide.style}
            className={styles.guide}>
            <header className={styles.hero}>
                <div className={styles.heroCopy}>
                    <p className={styles.brand}>{guide.brand}</p>
                    <h3>{name}</h3>
                    <p>{guide.intro[lang]}</p>
                </div>
                <div className={styles.heroImage}>{renderPhoto(guide.hero)}</div>
            </header>
            {guide.sections.map(section => {
                const single = section.photos?.length === 1 && !section.table;
                return <section key={section.title.en} className={single ? styles.feature : styles.section}>
                    <div className={styles.sectionCopy}>
                        <h4>{section.title[lang]}</h4>
                        {section.body && <p>{section.body[lang]}</p>}
                    </div>
                    {single && <figure>{renderPhoto(section.photos![0])}</figure>}
                    {section.table && <table className={styles.table} aria-label={section.title[lang]}>
                        <thead><tr>{section.table.headings.map(cell => <th scope="col" key={cell.en}>{cell[lang]}</th>)}</tr></thead>
                        <tbody>{section.table.rows.map(row => <tr key={row[0].en}>
                            <th scope="row">{row[0][lang]}</th>
                            {row.slice(1).map((cell, index) => <td key={index}>{cell[lang]}</td>)}
                        </tr>)}</tbody>
                    </table>}
                    {!single && !!section.photos?.length && <div className={styles.gallery}>
                        {section.photos.map(photo => <figure key={photo.src}>
                            {renderPhoto(photo)}
                            <figcaption>{photo.caption[lang]}</figcaption>
                        </figure>)}
                    </div>}
                </section>;
            })}
            <footer><a href={source} target="_blank" rel="noopener noreferrer">{guide.sourceName[lang]} ↗</a></footer>
        </article>
    );
}
