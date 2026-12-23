import {
  applyMenuTextReplace,
  previewMenuTextReplace,
} from "lib/menuTextReplace.js";

const SAMPLE_SECTIONS = [
  {
    title: "Sucos Naturais",
    items: [
      {
        id: "1",
        name: "Graviola (Copo 400ml)",
        ingredients: "",
        priceText: "11,90",
      },
      {
        id: "2",
        name: "Graviola (Jarra 800ml)",
        ingredients: "",
        priceText: "17,90",
      },
      {
        id: "3",
        name: "Laranja (Jarra 800ml)",
        ingredients: "Laranja natural na jarra 800ml",
        priceText: "17,90",
      },
    ],
  },
  {
    title: "Bebidas",
    items: [
      {
        id: "4",
        name: "Refrigerante (600ml)",
        ingredients: "Garrafa 800ml promocional",
        priceText: "10,90",
      },
    ],
  },
];

describe("lib/menuTextReplace.js", () => {
  test("counts and replaces occurrences within a specific section only", () => {
    const preview = previewMenuTextReplace(SAMPLE_SECTIONS, "800ml", "600ml", {
      sectionIndex: 0,
    });
    expect(preview).toEqual({
      itemCount: 2,
      occurrenceCount: 3,
      wouldEmptyName: false,
    });

    const result = applyMenuTextReplace(SAMPLE_SECTIONS, "800ml", "600ml", {
      sectionIndex: 0,
    });
    expect(result.itemCount).toBe(2);
    expect(result.occurrenceCount).toBe(3);
    expect(result.sections[0].items[1].name).toBe("Graviola (Jarra 600ml)");
    expect(result.sections[0].items[2].name).toBe("Laranja (Jarra 600ml)");
    expect(result.sections[0].items[2].ingredients).toBe(
      "Laranja natural na jarra 600ml",
    );
    expect(result.sections[1].items[0].ingredients).toBe(
      "Garrafa 800ml promocional",
    );
  });

  test("replaces across the entire menu when sectionIndex is null", () => {
    const result = applyMenuTextReplace(SAMPLE_SECTIONS, "800ML", "600ml");
    expect(result.itemCount).toBe(3);
    expect(result.occurrenceCount).toBe(4);
    expect(result.sections[1].items[0].ingredients).toBe(
      "Garrafa 600ml promocional",
    );
  });

  test("prevents leaving an item with an empty name when removing text", () => {
    const sections = [
      {
        title: "Sucos",
        items: [{ id: "1", name: "Graviola", ingredients: "", priceText: "" }],
      },
    ];
    const result = applyMenuTextReplace(sections, "Graviola", "");
    expect(result.wouldEmptyName).toBe(true);
    expect(result.itemCount).toBe(0);
    expect(result.sections).toBe(sections);
  });

  test("collapses redundant spaces when removing a word inside a name", () => {
    const sections = [
      {
        title: "Sucos",
        items: [
          {
            id: "1",
            name: "Suco Jarra Laranja",
            ingredients: "",
            priceText: "",
          },
        ],
      },
    ];
    const result = applyMenuTextReplace(sections, "Jarra", "");
    expect(result.itemCount).toBe(1);
    expect(result.sections[0].items[0].name).toBe("Suco Laranja");
  });
});
