#!/usr/bin/env node
// 为 pi-ai 的 openai-completions.js 添加逐模型流控制。
// pi-ai 硬编码 stream:true，此补丁改为按配置决定是否流式传输。

const fs = require("fs");

const file = process.argv[2] ||
  "/home/agent/.npm-global/lib/node_modules/openclaw/node_modules/@mariozechner/pi-ai/dist/providers/openai-completions.js";

let code = fs.readFileSync(file, "utf8");

const anchor = `const openaiStream = await client.chat.completions.create(params, { signal: options?.signal });
            stream.push({ type: "start", partial: output });
            let currentBlock = null;
            const blocks = output.content;
            const blockIndex = () => blocks.length - 1;`;

if (!code.includes(anchor)) {
  if (code.includes("nonStreamParams")) {
    console.log("patch-streaming.js: 已打补丁，跳过");
    process.exit(0);
  }
  console.error("patch-streaming.js: 未找到锚点文本，pi-ai 版本可能已变更");
  process.exit(1);
}

const replacement = `// PATCHED: 逐模型流控制
            let _skipStreamLoop = false;
            let _shouldStream = false;
            try {
                const _fs = require('fs');
                const _streamCfg = JSON.parse(_fs.readFileSync('/home/agent/.openclaw/streaming.json', 'utf8'));
                _shouldStream = (_streamCfg[params.model] ?? _streamCfg['general/' + params.model]) === true;
            } catch(_e) { /* 配置读取失败，保持非流式 */ }
            let openaiStream;
            let currentBlock = null;
            let blocks;
            let blockIndex;
            if (_shouldStream) {
                openaiStream = await client.chat.completions.create(params, { signal: options?.signal });
                stream.push({ type: "start", partial: output });
                blocks = output.content;
                blockIndex = () => blocks.length - 1;
            } else {
                const nonStreamParams = { ...params, stream: false };
                delete nonStreamParams.stream_options;
                const completion = await client.chat.completions.create(nonStreamParams, { signal: options?.signal });
                stream.push({ type: "start", partial: output });
                blocks = output.content;
                blockIndex = () => blocks.length - 1;
                if (completion.usage) {
                    const cachedTokens = completion.usage.prompt_tokens_details?.cached_tokens || 0;
                    const inp = (completion.usage.prompt_tokens || 0) - cachedTokens;
                    const out = completion.usage.completion_tokens || 0;
                    output.usage = { input: inp, output: out, cacheRead: cachedTokens, cacheWrite: 0, totalTokens: inp + out + cachedTokens, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
                }
                const _choice = completion.choices?.[0];
                const _msg = _choice?.message;
                if (_msg?.reasoning_content) {
                    const blk = { type: "thinking", thinking: _msg.reasoning_content, thinkingSignature: "reasoning_content" };
                    blocks.push(blk);
                    stream.push({ type: "thinking_start", contentIndex: blockIndex(), partial: output });
                    stream.push({ type: "thinking_delta", contentIndex: blockIndex(), delta: _msg.reasoning_content, partial: output });
                    stream.push({ type: "thinking_end", contentIndex: blockIndex(), content: _msg.reasoning_content, partial: output });
                }
                if (_msg?.content) {
                    const blk = { type: "text", text: _msg.content };
                    blocks.push(blk);
                    stream.push({ type: "text_start", contentIndex: blockIndex(), partial: output });
                    stream.push({ type: "text_delta", contentIndex: blockIndex(), delta: _msg.content, partial: output });
                    stream.push({ type: "text_end", contentIndex: blockIndex(), content: _msg.content, partial: output });
                }
                if (_msg?.tool_calls) {
                    for (const _tc of _msg.tool_calls) {
                        let _args = {};
                        try { _args = JSON.parse(_tc.function.arguments || "{}"); } catch(e) { _args = {}; }
                        const blk = { type: "toolCall", id: _tc.id, name: _tc.function.name, arguments: _args };
                        blocks.push(blk);
                        stream.push({ type: "toolcall_start", contentIndex: blockIndex(), partial: output });
                        stream.push({ type: "toolcall_delta", contentIndex: blockIndex(), delta: _tc.function.arguments || "{}", partial: output });
                        stream.push({ type: "toolcall_end", contentIndex: blockIndex(), toolCall: blk, partial: output });
                    }
                }
                if (_choice?.finish_reason === "tool_calls") output.stopReason = "toolUse";
                else if (_choice?.finish_reason === "length") output.stopReason = "maxTokens";
                else output.stopReason = "stop";
                stream.push({ type: "done", reason: output.stopReason, message: output });
                stream.end();
                _skipStreamLoop = true;
            }`;

code = code.replace(anchor, replacement);
code = code.replace(
  "for await (const chunk of openaiStream) {",
  "for await (const chunk of (_skipStreamLoop ? [] : openaiStream)) {"
);

fs.writeFileSync(file, code);
console.log("patch-streaming.js: 补丁应用成功");
