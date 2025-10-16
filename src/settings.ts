import i18next from "i18next";
import { Notice, PluginSettingTab, Setting } from "obsidian";
import type HaloPlugin from "./main";
import { HaloSitesModal } from "./sites-modal";

export interface HaloSite {
  name: string;
  url: string;
  token: string;
  default: boolean;
}

export interface HaloSetting {
  sites: HaloSite[];
  publishByDefault: boolean;
  imageUpload: HaloImageUploadSetting;
}

export const DEFAULT_SETTINGS: HaloSetting = {
  sites: [],
  publishByDefault: false,
  imageUpload: {
    enabled: false,
    cacheEnabled: true,
    cache: {},
    onFailure: "skip",
    wikilinkToMarkdown: true,
    allowedExtensions: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"],
    maxSizeMB: 10,
    timeoutMs: 20000,
    retry: 1,
  },
};

export class HaloSettingTab extends PluginSettingTab {
  constructor(private readonly plugin: HaloPlugin) {
    super(plugin.app, plugin);
  }

  display() {
    const { containerEl } = this;

    containerEl.empty();

    new Setting(containerEl)
      .setName(i18next.t("settings.site.name"))
      .setDesc(i18next.t("settings.site.description"))
      .addButton((button) =>
        button.setButtonText(i18next.t("settings.site.actions.open")).onClick(() => {
          new HaloSitesModal(this.plugin).open();
        }),
      );

    new Setting(containerEl)
      .setName(i18next.t("settings.publishByDefault.name"))
      .setDesc(i18next.t("settings.publishByDefault.description"))
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.publishByDefault).onChange((value) => {
          this.plugin.settings.publishByDefault = value;
          this.plugin.saveSettings();
        });
      });

    // Image upload settings
    new Setting(containerEl)
      .setName(i18next.t("settings.imageUpload.enabled.name"))
      .setDesc(i18next.t("settings.imageUpload.enabled.description"))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.imageUpload.enabled).onChange((v) => {
          this.plugin.settings.imageUpload.enabled = v;
          this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName(i18next.t("settings.imageUpload.cacheEnabled.name"))
      .setDesc(i18next.t("settings.imageUpload.cacheEnabled.description"))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.imageUpload.cacheEnabled).onChange((v) => {
          this.plugin.settings.imageUpload.cacheEnabled = v;
          this.plugin.saveSettings();
        }),
      );


    new Setting(containerEl)
      .setName(i18next.t("settings.imageUpload.clearCache.name"))
      .setDesc(i18next.t("settings.imageUpload.clearCache.description"))
      .addButton((button) =>
        button.setButtonText(i18next.t("settings.imageUpload.clearCache.button")).onClick(async () => {
          this.plugin.settings.imageUpload.cache = {};
          await this.plugin.saveSettings();
          new Notice(i18next.t("settings.imageUpload.clearCache.notice"));
        }),
      );

    new Setting(containerEl)
      .setName(i18next.t("settings.imageUpload.onFailure.name"))
      .setDesc(i18next.t("settings.imageUpload.onFailure.description"))
      .addDropdown((dd) => {
        dd.addOptions({
          skip: i18next.t("settings.imageUpload.onFailure.options.skip"),
          abort: i18next.t("settings.imageUpload.onFailure.options.abort"),
        })
          .setValue(this.plugin.settings.imageUpload.onFailure || "skip")
          .onChange((v) => {
            this.plugin.settings.imageUpload.onFailure = v === "abort" ? "abort" : "skip";
            this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName(i18next.t("settings.imageUpload.wikilinkToMarkdown.name"))
      .setDesc(i18next.t("settings.imageUpload.wikilinkToMarkdown.description"))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.imageUpload.wikilinkToMarkdown).onChange((v) => {
          this.plugin.settings.imageUpload.wikilinkToMarkdown = v;
          this.plugin.saveSettings();
        }),
      );
  }
}

export interface HaloImageUploadSetting {
  /** Enable auto image upload on publish */
  enabled: boolean;
  /** Enable cross-session cache to avoid re-uploading unchanged images */
  cacheEnabled: boolean;
  /** Cache store: per-site maps of key -> { url, id?, t } */
  cache: Record<string, Record<string, { url: string; id?: string; t: number }>>;
  /** Failure strategy when an image upload fails */
  onFailure?: "skip" | "abort";
  /** Convert Obsidian wikilinks to markdown image */
  wikilinkToMarkdown: boolean;
  /** Optional Halo storage policy name to target specific bucket/strategy */
  /** Allowed image extensions */
  allowedExtensions: string[];
  /** Max image size in MB */
  maxSizeMB: number;
  /** Request timeout for upload */
  timeoutMs: number;
  /** Retry times on transient failure */
  retry: number;
}
