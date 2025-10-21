import definePlugin, { OptionType } from "@utils/types";
import { UserStore, React } from "@webpack/common";
import { definePluginSettings } from "@api/Settings";

/**
 * Settings persistidas (definePluginSettings)
 */
const settings = definePluginSettings("EntrySound", {
  soundUrl: {
    type: OptionType.STRING,
    name: "Som (URL ou data:URI)",
    description:
      "Cole uma URL (http(s)) ou use Upload (recomendado). O Upload salva como data:URI e evita CSP/CORS.",
    default: "",
  },
  volume: {
    type: OptionType.NUMBER,
    name: "Volume",
    description: "Volume (0.0 - 1.0)",
    default: 1,
  },
});

const EntrySound = definePlugin({
  name: "EntrySound",
  description:
    "Toca um som localmente ao entrar em um canal de voz (upload local para contornar CSP).",
  authors: [{ name: "ismaelithalo", id: 0n }],

  // Para compatibilidade com UIs que geram campos automaticamente
  options: {
    soundUrl: {
      type: OptionType.STRING,
      description: "URL ou data:URI do som",
      default: "",
    },
    volume: {
      type: OptionType.NUMBER,
      description: "Volume",
      default: 1,
    },
  },

  // registra o settings criado acima para persistência correta
  settings,

  // handler de flux para detectar entrada em VC
  flux: {
    VOICE_STATE_UPDATES({ voiceStates }: { voiceStates: Array<any> }) {
      try {
        const myId = UserStore.getCurrentUser().id;
        const cfg = settings.store;
        const url = cfg.soundUrl?.trim();
        console.log("[EntrySound] VOICE_STATE_UPDATES payload:", voiceStates);
        if (!url) return;

        for (const s of voiceStates) {
          if (s.userId !== myId) continue;
          const joined = !!s.channelId && !s.oldChannelId;
          if (joined) {
            console.log(
              "[EntrySound] Detectado join do usuário local. Tentando tocar:",
              url
            );
            playUrl(url, cfg.volume ?? 1).catch((e) =>
              console.error("[EntrySound] playUrl falhou:", e)
            );
          }
        }
      } catch (e) {
        console.error("[EntrySound] Erro no handler VOICE_STATE_UPDATES:", e);
      }
    },
  },

  // componente customizado para a aba de configurações do plugin
  settingsAboutComponent: () => {
    // Forçador simples de re-render para refletir mudanças feitas fora do React (settings.store).
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      const id = setInterval(() => setTick((t) => t + 1), 500);
      return () => clearInterval(id);
    }, []);

    const cfg = settings.store;

    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          paddingTop: 4,
        }}
      >
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          URL / Data-URI:
          <input
            value={cfg.soundUrl ?? ""}
            onChange={(e) => {
              cfg.soundUrl = e.target.value;
            }}
            placeholder="Cole a URL ou use Upload"
            style={{ padding: "6px 8px", borderRadius: 4 }}
          />
        </label>

        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => (window as any).EntrySoundUpload?.()}>
            Upload
          </button>
          <button onClick={() => (window as any).EntrySoundPlayTest?.()}>
            Testar
          </button>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span>Volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={String(cfg.volume ?? 1)}
            onChange={(e) => {
              cfg.volume = Number(e.target.value);
            }}
            style={{ flex: 1 }}
          />
          <span>{Math.round((cfg.volume ?? 1) * 100)}%</span>
        </label>

        <div style={{ color: "#888", fontSize: 13 }}>
          Dica: use Upload para salvar o som como data:URI e evitar problemas de
          CSP/CORS.
        </div>
      </div>
    );
  },

  start() {
    console.log("[EntrySound] plugin started.");

    // Test/play helpers globais (úteis no console)
    (window as any).EntrySoundPlayTest = (testUrl?: string) => {
      const cfg = settings.store;
      const url = testUrl?.trim() || cfg.soundUrl?.trim();
      if (!url) {
        console.warn("[EntrySound] Nenhuma URL fornecida para o teste.");
        return;
      }
      console.log("[EntrySound] Test play requested for:", url);
      playUrl(url, cfg.volume ?? 1).catch((e) =>
        console.error("[EntrySound] Test play falhou:", e)
      );
    };

    (window as any).EntrySoundUpload = async () => {
      try {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "audio/*";
        input.style.display = "none";
        document.body.appendChild(input);

        const file: File | null = await new Promise((resolve) => {
          input.onchange = () =>
            resolve(input.files && input.files[0] ? input.files[0] : null);
          input.click();
        });

        document.body.removeChild(input);
        if (!file) return;

        const MAX_BYTES = 8 * 1024 * 1024; // 8MB
        if (file.size > MAX_BYTES) {
          console.warn(
            `[EntrySound] Arquivo muito grande (${(
              file.size /
              1024 /
              1024
            ).toFixed(2)} MB). Máx ${(MAX_BYTES / (1024 * 1024)).toFixed(
              1
            )} MB.`
          );
          return;
        }

        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string | ArrayBuffer | null;
          if (typeof result === "string") {
            settings.store.soundUrl = result; // salva data:URI
            console.log(
              "[EntrySound] Arquivo carregado e salvo em settings.store.soundUrl (data:URI)."
            );
          } else {
            console.error(
              "[EntrySound] FileReader retornou ArrayBuffer inesperado."
            );
          }
        };
        reader.onerror = (ev) =>
          console.error("[EntrySound] Erro ao ler arquivo:", ev);
        reader.readAsDataURL(file);
      } catch (e) {
        console.error("[EntrySound] EntrySoundUpload falhou:", e);
      }
    };
  },

  stop() {
    try {
      delete (window as any).EntrySoundPlayTest;
    } catch {}
    try {
      delete (window as any).EntrySoundUpload;
    } catch {}
    console.log("[EntrySound] plugin stopped.");
  },
});

/**
 * Função de reprodução (igual à versão anterior: data/blob direto, fallback fetch->blob)
 */
async function playUrl(url: string, volume: number): Promise<void> {
  if (url.startsWith("data:") || url.startsWith("blob:")) {
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, volume ?? 1));
    await audio.play();
    return;
  }

  // tentativas com logs e fallback igual à versão anterior
  try {
    const audio = new Audio();
    audio.preload = "auto";
    audio.crossOrigin = "anonymous";
    audio.src = url;
    audio.volume = Math.max(0, Math.min(1, volume ?? 1));

    await new Promise<void>((resolve, reject) => {
      let resolved = false;
      audio.oncanplaythrough = () => {
        audio
          .play()
          .then(() => {
            resolved = true;
            resolve();
          })
          .catch(reject);
      };
      audio.onerror = (ev) => {
        if (!resolved) reject(audio.error || new Error("audio.onerror"));
      };
      setTimeout(() => {
        if (!resolved)
          reject(new Error("direct load timeout or blocked by CSP/autoplay"));
      }, 2000);
    });
    return;
  } catch (directErr) {
    console.warn(
      "[EntrySound] Carregamento direto falhou, tentando fetch->blob. Erro:",
      directErr
    );
  }

  try {
    const resp = await fetch(url, { mode: "cors" });
    if (!resp.ok) throw new Error(`fetch failed: ${resp.status}`);
    const blob = await resp.blob();
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
    audio.volume = Math.max(0, Math.min(1, volume ?? 1));
    await audio.play();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    return;
  } catch (fetchErr) {
    console.error(
      "[EntrySound] fetch->blob fallback falhou (provável CORS):",
      fetchErr
    );
    throw fetchErr;
  }
}

export default EntrySound;
