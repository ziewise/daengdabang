export type GuideText = { ko: string; en: string };
export type GuidePhoto = { src: string; width: number; height: number; caption: GuideText };
export type GuideSection = {
    title: GuideText;
    body?: GuideText;
    photos?: readonly GuidePhoto[];
    table?: { headings: readonly GuideText[]; rows: readonly (readonly GuideText[])[] };
};
export type ManufacturerGuide = {
    style: "soopa" | "onetigris" | "packt";
    brand: string;
    intro: GuideText;
    hero: GuidePhoto;
    sections: readonly GuideSection[];
    sourceName: GuideText;
};

// The editor exposes a plain-text version of the same guide. A later edit takes
// precedence over the illustrated source edition for that language.
export function guideDescription(guide: ManufacturerGuide, lang: keyof GuideText) {
    return [guide.intro[lang], ...guide.sections.map(section => [
        section.title[lang], section.body?.[lang],
        ...(section.table ? [section.table.headings, ...section.table.rows].map(row => row.map(cell => cell[lang]).join(" · ")) : []),
        ...((section.photos?.length ?? 0) > 1 ? section.photos!.map(photo => photo.caption[lang]) : []),
    ].filter(Boolean).join("\n"))].join("\n\n");
}
