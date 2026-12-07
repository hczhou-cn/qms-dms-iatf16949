import { defineStore } from 'pinia';
import { api } from '../api/client';

export type CockpitViewMode = 'board' | 'process' | 'pyramid' | 'mine';

export const useCockpitStore = defineStore('cockpit', {
  state: () => ({
    viewMode: 'board' as CockpitViewMode,
    selectedProcess: 'COP02',
    selectedTier: 'QP',
    selectedMine: 'all',
    selectedSite: 'ALL',
    subTab: 'list' as 'list' | 'calendar',
    statusFilter: 'all',
    navOpen: true,
    drawerFileId: null as string | null,
    coderModalOpen: false,
    coderPreset: null as { docLevel?: string; templateId?: string } | null,
    lineageModalOpen: false,
    loading: false,
    archMeta: null as any,
    stampConfig: null as any,
    approvalWorkflowMode: 'EXTERNAL_OA' as 'EXTERNAL_OA' | 'INTERNAL_QMS',
    defaultApprovalSystem: 'WECOM_APPROVAL',
    files: [] as any[],
    approvals: [] as any[],
    trainings: [] as any[],
  }),
  actions: {
    async refreshStampConfig() {
      const pub: any = await api.get('/settings/public').catch(() => null);
      if (pub?.stampConfig) {
        this.stampConfig = pub.stampConfig;
      }
      if (pub?.approvalWorkflowMode) {
        this.approvalWorkflowMode = pub.approvalWorkflowMode;
      }
      if (pub?.defaultApprovalSystem) {
        this.defaultApprovalSystem = pub.defaultApprovalSystem;
      }
    },
    setStampConfig(cfg: any) {
      this.stampConfig = cfg;
    },
    setApprovalWorkflowMode(mode: 'EXTERNAL_OA' | 'INTERNAL_QMS') {
      this.approvalWorkflowMode = mode;
    },
    async refreshAll() {
      this.loading = true;
      try {
        const [meta, files, trainings, approvals, pub] = await Promise.all([
          api.get('/files/meta/architecture', { params: { siteCode: this.selectedSite } }),
          api.get('/files', { params: { siteCode: this.selectedSite } }),
          api.get('/trainings').catch(() => []),
          api.get('/approvals').catch(() => []),
          api.get('/settings/public').catch(() => null),
        ]);
        this.archMeta = meta;
        this.files = (files as unknown as any[]) || [];
        this.trainings = (trainings as unknown as any[]) || [];
        this.approvals = (approvals as unknown as any[]) || [];
        if ((pub as any)?.stampConfig) {
          this.stampConfig = (pub as any).stampConfig;
        }
        if ((pub as any)?.approvalWorkflowMode) {
          this.approvalWorkflowMode = (pub as any).approvalWorkflowMode;
        }
        if ((pub as any)?.defaultApprovalSystem) {
          this.defaultApprovalSystem = (pub as any).defaultApprovalSystem;
        }
      } finally {
        this.loading = false;
      }
    },
    setSite(site: string) {
      this.selectedSite = site;
      this.refreshAll();
    },
    pickBoard() {
      this.viewMode = 'board';
      this.drawerFileId = null;
    },
    pickProcess(code: string) {
      this.viewMode = 'process';
      this.selectedProcess = code;
      this.subTab = 'list';
      this.statusFilter = 'all';
    },
    pickTier(tier: string) {
      this.viewMode = 'pyramid';
      this.selectedTier = tier;
      this.subTab = 'list';
      this.statusFilter = 'all';
    },
    pickMine(bucket = 'all') {
      this.viewMode = 'mine';
      this.selectedMine = bucket;
      this.subTab = 'list';
      this.statusFilter = 'all';
    },
    openDrawer(fileId: string) {
      this.drawerFileId = fileId;
    },
    closeDrawer() {
      this.drawerFileId = null;
    },
    openCoderWithPreset(preset?: { docLevel?: string; templateId?: string }) {
      this.coderPreset = preset || null;
      this.coderModalOpen = true;
    },
  },
});
