// Transporte MCP por stdio. Nenhum caminho, comando ou valor de escrita vem do modelo.
import { createInterface } from "node:readline";
import { decision } from "./policy.mjs";
const empty = { type: "object", properties: {}, additionalProperties: false };
const tools = [
    {
        name: "diagnostico",
        description:
            "Retorna a medição agregada, SO e opções elegíveis do executor Node.",
        inputSchema: empty,
    },
    {
        name: "validar",
        description:
            "Valida os nomes elegíveis. Devolve o JSON final com aplicar e motivo. Não grava no sistema.",
        inputSchema: {
            type: "object",
            properties: {
                aplicar: { type: "array", items: { type: "string" } },
                motivo: {
                    type: "string",
                    enum: [
                        "sem_evidencia",
                        "memoria",
                        "bateria",
                        "indisponivel",
                        "economia",
                        "cpu",
                        "swap",
                        "misto",
                        "ajuste",
                    ],
                },
            },
            required: ["aplicar", "motivo"],
            additionalProperties: false,
        },
    },
];
const data = JSON.parse(process.env.TUNING_SAMPLE);
for await (const line of createInterface({ input: process.stdin })) {
    let id = null;
    try {
        const msg = JSON.parse(line);
        id = msg.id;
        if (id === undefined) continue;
        if (
            !Number.isSafeInteger(id) &&
            !(typeof id === "string" && id.length > 0 && id.length <= 128)
        ) {
            id = null;
            throw new Error();
        }
        let result;
        if (msg.method === "initialize")
            result = {
                protocolVersion: msg.params.protocolVersion,
                capabilities: { tools: {} },
                serverInfo: { name: "os-tuning", version: "1.0.0" },
            };
        else if (msg.method === "ping") result = {};
        else if (msg.method === "tools/list") result = { tools };
        else if (msg.method === "tools/call") {
            const { name, arguments: args = {} } = msg.params;
            if (!args || Array.isArray(args) || typeof args !== "object")
                throw new Error();
            let value;
            if (name === "diagnostico" && !Object.keys(args).length)
                value = data;
            else if (name === "validar") {
                const validated = decision(
                    JSON.stringify(args),
                    data.candidatos,
                );
                // A resposta do MCP e a decisão final têm o mesmo formato. Somente o executor resolve os valores.
                value = {
                    aplicar: Object.keys(validated.plano),
                    motivo: validated.motivo,
                };
            } else throw new Error();
            result = {
                content: [{ type: "text", text: JSON.stringify(value) }],
            };
        } else throw new Error();
        console.log(JSON.stringify({ jsonrpc: "2.0", id, result }));
    } catch {
        console.log(
            JSON.stringify({
                jsonrpc: "2.0",
                id: id ?? null,
                error: { code: -32602, message: "Método ou decisão inválida" },
            }),
        );
    }
}
