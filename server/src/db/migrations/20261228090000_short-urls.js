/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  if (!(await knex.schema.hasTable("short_urls"))) {
    await knex.schema.createTable("short_urls", (t) => {
      t.bigIncrements("id").primary();
      t.string("slug", 64).notNullable().unique();
      t.text("long_url").notNullable();
      t.timestamp("expires_at", { useTz: true }).nullable();
      t.timestamps(true, true);
    });

    await knex.schema.alterTable("short_urls", (t) => {
      t.index(["created_at"], "short_urls_created_at_idx");
    });
  }

  if (!(await knex.schema.hasTable("short_url_visits"))) {
    await knex.schema.createTable("short_url_visits", (t) => {
      t.bigIncrements("id").primary();
      t.bigInteger("short_url_id").unsigned().notNullable();
      t.timestamp("requested_at", { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.string("ip_address", 128).nullable();
      t.text("user_agent").nullable();
      t.text("referrer").nullable();

      t
        .foreign("short_url_id")
        .references("id")
        .inTable("short_urls")
        .onDelete("CASCADE");
    });

    await knex.schema.alterTable("short_url_visits", (t) => {
      t.index(["short_url_id", "requested_at"], "short_url_visits_lookup_idx");
    });
  }
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  if (await knex.schema.hasTable("short_url_visits")) {
    await knex.schema.dropTable("short_url_visits");
  }

  if (await knex.schema.hasTable("short_urls")) {
    await knex.schema.dropTable("short_urls");
  }
};
