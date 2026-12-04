// Permite relatos de estabelecimentos inexistentes na fila unificada de
// `support_requests`, vinculando diretamente o local informado (`place_id`).
exports.up = (pgm) => {
  pgm.addColumn("support_requests", {
    place_id: {
      type: "uuid",
      notNull: false,
      references: "places",
      onDelete: "SET NULL",
    },
  });

  pgm.dropConstraint("support_requests", "support_requests_category_check");

  pgm.addConstraint("support_requests", "support_requests_category_check", {
    check:
      "category IN ('missing_place', 'nonexistent_place', 'general_help', 'account_help')",
  });

  pgm.createIndex("support_requests", ["place_id"], {
    name: "support_requests_place_id_idx",
    where: "place_id IS NOT NULL",
  });
};

exports.down = false;
