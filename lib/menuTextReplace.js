function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeQuery(raw) {
  return String(raw ?? "")
    .normalize("NFC")
    .trim();
}

function cleanSpacesWhenRemoving(text, replacementEmpty) {
  if (!replacementEmpty) return text.trim();
  return text.replace(/\s{2,}/g, " ").trim();
}

function replaceInField(rawValue, pattern, replacement) {
  const original = String(rawValue ?? "").normalize("NFC");
  if (!original) {
    return { text: original, occurrences: 0 };
  }

  let occurrences = 0;
  const replaced = original.replace(pattern, () => {
    occurrences += 1;
    return replacement;
  });

  if (occurrences === 0) {
    return { text: original, occurrences: 0 };
  }

  const next = cleanSpacesWhenRemoving(replaced, replacement === "");
  if (next === original) {
    return { text: original, occurrences: 0 };
  }

  return { text: next, occurrences };
}

function buildPattern(search) {
  const cleanSearch = normalizeQuery(search);
  if (!cleanSearch) return null;
  return new RegExp(escapeRegExp(cleanSearch), "gi");
}

export function previewMenuTextReplace(
  sections,
  search,
  replacement,
  { sectionIndex = null } = {},
) {
  const pattern = buildPattern(search);
  if (!pattern || !Array.isArray(sections)) {
    return { itemCount: 0, occurrenceCount: 0, wouldEmptyName: false };
  }

  const cleanReplacement = normalizeQuery(replacement);
  let itemCount = 0;
  let occurrenceCount = 0;
  let wouldEmptyName = false;

  sections.forEach((section, sIdx) => {
    if (sectionIndex !== null && sIdx !== sectionIndex) return;
    for (const item of section?.items || []) {
      const nameRes = replaceInField(item?.name, pattern, cleanReplacement);
      const ingRes = replaceInField(
        item?.ingredients,
        pattern,
        cleanReplacement,
      );
      const itemOccurrences = nameRes.occurrences + ingRes.occurrences;
      if (itemOccurrences > 0) {
        if (nameRes.occurrences > 0 && !nameRes.text) {
          wouldEmptyName = true;
        }
        itemCount += 1;
        occurrenceCount += itemOccurrences;
      }
    }
  });

  return { itemCount, occurrenceCount, wouldEmptyName };
}

export function applyMenuTextReplace(
  sections,
  search,
  replacement,
  { sectionIndex = null } = {},
) {
  const preview = previewMenuTextReplace(sections, search, replacement, {
    sectionIndex,
  });
  if (preview.itemCount === 0 || preview.wouldEmptyName) {
    return {
      sections,
      itemCount: 0,
      occurrenceCount: 0,
      wouldEmptyName: preview.wouldEmptyName,
    };
  }

  const pattern = buildPattern(search);
  const cleanReplacement = normalizeQuery(replacement);
  let itemCount = 0;
  let occurrenceCount = 0;

  const nextSections = sections.map((section, sIdx) => {
    if (sectionIndex !== null && sIdx !== sectionIndex) {
      return section;
    }

    let sectionChanged = false;
    const nextItems = (section.items || []).map((item) => {
      const nameRes = replaceInField(item.name, pattern, cleanReplacement);
      const ingRes = replaceInField(
        item.ingredients,
        pattern,
        cleanReplacement,
      );
      const itemOccurrences = nameRes.occurrences + ingRes.occurrences;
      if (itemOccurrences === 0) return item;

      sectionChanged = true;
      itemCount += 1;
      occurrenceCount += itemOccurrences;
      return {
        ...item,
        name: nameRes.text,
        ingredients: ingRes.text,
      };
    });

    return sectionChanged ? { ...section, items: nextItems } : section;
  });

  return {
    sections: nextSections,
    itemCount,
    occurrenceCount,
    wouldEmptyName: false,
  };
}
