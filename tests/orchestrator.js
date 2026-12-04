import retry from "async-retry";
import { faker } from "@faker-js/faker";

import database from "infra/database.js";
import migrator from "models/migrator.js";
import user from "models/user.js";
import session from "models/session.js";
import activation from "models/activation.js";
import webserver from "infra/webserver.js";

const emailHttpUrl = `http://${process.env.EMAIL_HTTP_HOST}:${process.env.EMAIL_HTTP_PORT}`;

async function waitForAllServices() {
  await waitForWebServer();
  await waitForEmailServer();

  async function waitForWebServer() {
    return retry(fetchStatusPage, {
      retries: 100,
      maxTimeout: 1000,
    });

    async function fetchStatusPage() {
      const response = await fetch(`${webserver.origin}/api/v1/status`);

      if (response.status !== 200) {
        throw Error();
      }
    }
  }

  async function waitForEmailServer() {
    return retry(fetchEmailPage, {
      retries: 100,
      maxTimeout: 1000,
    });

    async function fetchEmailPage() {
      const response = await fetch(emailHttpUrl);

      if (response.status !== 200) {
        throw Error();
      }
    }
  }
}

async function clearDatabase() {
  await database.query("drop schema public cascade; create schema public;");
}

async function runPendingMigrations() {
  await migrator.runPendingMigrations();
}

async function createUser(userObject) {
  return await user.create({
    username:
      userObject?.username || faker.internet.username().replace(/[_.-]/g, ""),
    email: userObject?.email || faker.internet.email(),
    password: userObject?.password || "validpassword",
  });
}

async function createSession(userObject) {
  return await session.create(userObject.id);
}

async function deleteAllEmails() {
  await fetch(`${emailHttpUrl}/messages`, {
    method: "DELETE",
  });
}

async function getLastEmail() {
  const emailListResponse = await fetch(`${emailHttpUrl}/messages`);
  const emailListBody = await emailListResponse.json();
  const lastEmailItem = emailListBody.pop();

  if (!lastEmailItem) {
    return null;
  }

  const emailTextResponse = await fetch(
    `${emailHttpUrl}/messages/${lastEmailItem.id}.plain`,
  );
  const emailTextBody = await emailTextResponse.text();

  lastEmailItem.text = emailTextBody;
  return lastEmailItem;
}

async function getEmails() {
  const emailListResponse = await fetch(`${emailHttpUrl}/messages`);
  const emailListBody = await emailListResponse.json();
  const detailed = [];

  for (const item of emailListBody) {
    const emailTextResponse = await fetch(
      `${emailHttpUrl}/messages/${item.id}.plain`,
    );
    const emailTextBody = await emailTextResponse.text();
    detailed.push({ ...item, text: emailTextBody });
  }

  return detailed;
}

function extractUUID(text) {
  const match = text.match(/[0-9a-fA-F-]{36}/);
  return match ? match[0] : null;
}

async function activateUser(inactiveUser) {
  return await activation.activateUserByUserId(inactiveUser.id);
}

async function addFeaturesToUser(userObject, features) {
  const updatedUser = await user.addFeatures(userObject.id, features);
  return updatedUser;
}

// Um cardápio gravado direto no banco, sem passar pela rota — que recusa um
// segundo cardápio para o mesmo lugar (ver `menu.create`). É o histórico de
// antes da trava, que continua no banco e que as leituras ainda precisam
// tratar. `createdAt` diz se ele é mais velho ou mais novo que o da rota.
async function insertMenu({ placeId, userId, itemNames, createdAt }) {
  const result = await database.query({
    text: `
      WITH new_menu AS (
        INSERT INTO menus (place_id, created_by, currency, created_at)
        VALUES ($1, $2, 'BRL', $3)
        RETURNING id
      ),
      new_section AS (
        INSERT INTO menu_sections (menu_id, position, title)
        SELECT id, 0, 'Pratos' FROM new_menu
        RETURNING id
      ),
      new_items AS (
        INSERT INTO menu_items (section_id, position, name)
        SELECT new_section.id, item.position - 1, item.name
        FROM new_section, unnest($4::text[]) WITH ORDINALITY AS item (name, position)
      )
      SELECT id FROM new_menu
    ;`,
    values: [placeId, userId, createdAt, itemNames],
  });
  return result.rows[0].id;
}

const orchestrator = {
  waitForAllServices,
  clearDatabase,
  runPendingMigrations,
  createUser,
  createSession,
  deleteAllEmails,
  getLastEmail,
  getEmails,
  extractUUID,
  activateUser,
  addFeaturesToUser,
  insertMenu,
};

export default orchestrator;
