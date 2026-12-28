// Configuração global do painel para avisos por e-mail quando novas
// solicitações chegam à fila de `support_requests` (destinatários, modo de
// envio SMTP e filtros de categoria/origem).
exports.up = (pgm) => {
  pgm.createTable("support_notification_settings", {
    singleton: {
      type: "boolean",
      primaryKey: true,
      notNull: true,
      default: true,
    },

    enabled: {
      type: "boolean",
      notNull: true,
      default: true,
    },

    recipient_mode: {
      type: "varchar(32)",
      notNull: true,
      default: "support_admins",
    },

    selected_user_ids: {
      type: "uuid[]",
      notNull: true,
      default: "{}",
    },

    extra_emails: {
      type: "text[]",
      notNull: true,
      default: "{}",
    },

    delivery_mode: {
      type: "varchar(24)",
      notNull: true,
      default: "individual",
    },

    categories: {
      type: "text[]",
      notNull: true,
      default: pgm.func(
        "ARRAY['missing_place', 'nonexistent_place', 'account_help', 'general_help']::text[]",
      ),
    },

    notify_direct_requests: {
      type: "boolean",
      notNull: true,
      default: true,
    },

    notify_recovery_escalation: {
      type: "boolean",
      notNull: true,
      default: true,
    },

    updated_by: {
      type: "uuid",
      notNull: false,
      references: "users",
      onDelete: "SET NULL",
    },

    updated_at: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("timezone('utc', now())"),
    },
  });

  pgm.addConstraint(
    "support_notification_settings",
    "support_notification_settings_singleton_check",
    {
      check: "singleton = true",
    },
  );

  pgm.addConstraint(
    "support_notification_settings",
    "support_notification_settings_recipient_mode_check",
    {
      check:
        "recipient_mode IN ('support_admins', 'all_admins', 'selected_admins', 'custom_only')",
    },
  );

  pgm.addConstraint(
    "support_notification_settings",
    "support_notification_settings_delivery_mode_check",
    {
      check: "delivery_mode IN ('individual', 'bcc', 'to_list')",
    },
  );

  pgm.addConstraint(
    "support_notification_settings",
    "support_notification_settings_categories_check",
    {
      check:
        "categories <@ ARRAY['missing_place', 'nonexistent_place', 'account_help', 'general_help']::text[]",
    },
  );
};

exports.down = false;
