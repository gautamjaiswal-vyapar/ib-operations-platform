import test from "node:test";
import assert from "node:assert/strict";
import { queryChatbot, parseChatbotRows } from "../server/chatbot.js";

const rows = [{ region: "West", revenue: 25000 }];
const input = { provider: "chatgpt", prompt: "Extract weekly revenue", sourceText: "West,25000" };

test("ChatGPT uses the server key and converts Responses output into rows", async () => {
  const result = await queryChatbot(input, { OPENAI_API_KEY: "test-key" }, {
    fetcher: async (url, options) => {
      assert.equal(url.href, "https://api.openai.com/v1/responses");
      assert.equal(options.headers.authorization, "Bearer test-key");
      const body = JSON.parse(options.body);
      assert.equal(body.store, false);
      assert.equal(JSON.parse(body.input).sourceData, input.sourceText);
      return Response.json({ output: [{ type: "message", content: [
        { type: "output_text", text: JSON.stringify({ rows }) }
      ] }] });
    }
  });
  assert.deepEqual(result, rows);
});

test("custom connectors use only the endpoint and credentials configured on the server", async () => {
  for (const format of ["json", "chat-completions"]) {
    const result = await queryChatbot({ ...input, provider: "custom", url: "https://ignored.example" }, {
      LENSROOM_CHATBOT_URL: "https://configured.example/query",
      LENSROOM_CHATBOT_FORMAT: format,
      LENSROOM_CHATBOT_MODEL: "custom-model",
      LENSROOM_CHATBOT_API_KEY: "custom-key",
      OPENAI_API_KEY: "never-forward-this"
    }, { fetcher: async (url, options) => {
      assert.equal(url.href, "https://configured.example/query");
      assert.equal(options.headers.authorization, "Bearer custom-key");
      assert.equal(options.redirect, "error");
      assert.equal(JSON.parse(options.body).model, "custom-model");
      return Response.json(format === "json" ? { rows } : {
        choices: [{ message: { content: JSON.stringify({ rows }) } }]
      });
    } });
    assert.deepEqual(result, rows);
  }
});

test("failed, empty or malformed replies cannot populate a dataset", async () => {
  await assert.rejects(queryChatbot(input, {}), /OPENAI_API_KEY/);
  assert.throws(() => parseChatbotRows({ status: "incomplete" }, "responses"), /cut off/);
  assert.throws(() => parseChatbotRows({ rows: [] }, "json"), /return between/);
  assert.throws(() => parseChatbotRows({ rows: [{ nested: { metric: 1 } }] }, "json"), /cells must/);
});
