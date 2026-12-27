import React, { useState, useEffect } from 'react';
import {
  Layers,
  Sparkles,
  Flag,
  AlertTriangle,
  Plus,
  Search,
  Filter,
  CheckCircle,
  XCircle,
  Eye,
  Trash2,
  Star,
  ExternalLink,
  RefreshCw,
  Cpu,
  DollarSign,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../api/client';
import {
  AdminCreativeAssetView,
  AdminAiProviderView,
  AdminFeatureFlagView,
  AdminReportView,
  CreativeAssetCategory,
  CreativeAssetLifecycleStatus,
} from '../types/admin';

export const CreativeStudioPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'assets' | 'ai' | 'flags' | 'reports'>('assets');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Creative Assets State
  const [assets, setAssets] = useState<AdminCreativeAssetView[]>([]);
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFeaturedFilter, setIsFeaturedFilter] = useState<boolean | undefined>(undefined);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<AdminCreativeAssetView | null>(null);

  // Form State for New Asset
  const [newAsset, setNewAsset] = useState<{
    name: string;
    type: CreativeAssetCategory;
    category: string;
    description: string;
    tags: string;
    format: string;
    fileSizeBytes: number;
    licenseType: string;
    authorName: string;
    status: CreativeAssetLifecycleStatus;
  }>({
    name: '',
    type: 'template',
    category: 'Cinematic',
    description: '',
    tags: '4k, cinematic, template',
    format: 'json',
    fileSizeBytes: 1048576,
    licenseType: 'royalty_free',
    authorName: 'Admin Studio',
    status: 'draft',
  });

  // AI Providers & Costs State
  const [aiProviders, setAiProviders] = useState<AdminAiProviderView[]>([]);
  const [aiCostAnalytics, setAiCostAnalytics] = useState<any>(null);

  // Feature Flags State
  const [featureFlags, setFeatureFlags] = useState<AdminFeatureFlagView[]>([]);

  // Reports State
  const [reports, setReports] = useState<AdminReportView[]>([]);
  const [reportFilter, setReportFilter] = useState<'all' | 'pending' | 'resolved' | 'dismissed'>('all');

  useEffect(() => {
    loadTabData();
  }, [activeTab, selectedType, selectedStatus, isFeaturedFilter, reportFilter]);

  const loadTabData = async () => {
    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'assets') {
        const res = await api.getCreativeAssets({
          type: selectedType !== 'all' ? selectedType : undefined,
          status: selectedStatus !== 'all' ? selectedStatus : undefined,
          search: searchQuery || undefined,
          isFeatured: isFeaturedFilter,
        });
        setAssets(res.items || []);
      } else if (activeTab === 'ai') {
        const [provRes, costRes] = await Promise.all([api.getAiProviders(), api.getAiCosts()]);
        setAiProviders(provRes || []);
        setAiCostAnalytics(costRes || null);
      } else if (activeTab === 'flags') {
        const flags = await api.getFeatureFlags();
        setFeatureFlags(flags || []);
      } else if (activeTab === 'reports') {
        const repRes = await api.getReports(reportFilter !== 'all' ? reportFilter : undefined);
        setReports(repRes || []);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  // Asset Actions
  const handlePublishAsset = async (id: string) => {
    try {
      const updated = await api.publishCreativeAsset(id);
      setAssets((prev) => prev.map((a) => (a.id === id ? updated : a)));
    } catch (err: any) {
      alert(`Publish failed: ${err.message}`);
    }
  };

  const handleDisableAsset = async (id: string) => {
    try {
      const updated = await api.disableCreativeAsset(id);
      setAssets((prev) => prev.map((a) => (a.id === id ? updated : a)));
    } catch (err: any) {
      alert(`Disable failed: ${err.message}`);
    }
  };

  const handleToggleFeature = async (id: string) => {
    try {
      const updated = await api.toggleFeatureCreativeAsset(id);
      setAssets((prev) => prev.map((a) => (a.id === id ? updated : a)));
    } catch (err: any) {
      alert(`Toggle feature failed: ${err.message}`);
    }
  };

  const handleDeleteAsset = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this asset?')) return;
    try {
      await api.deleteCreativeAsset(id);
      setAssets((prev) => prev.filter((a) => a.id !== id));
      if (previewAsset?.id === id) setPreviewAsset(null);
    } catch (err: any) {
      alert(`Delete failed: ${err.message}`);
    }
  };

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createCreativeAsset({
        ...newAsset,
        tags: newAsset.tags.split(',').map((t) => t.trim()).filter(Boolean),
      });
      setAssets((prev) => [created, ...prev]);
      setIsCreateModalOpen(false);
      setNewAsset({
        name: '',
        type: 'template',
        category: 'Cinematic',
        description: '',
        tags: '4k, cinematic, template',
        format: 'json',
        fileSizeBytes: 1048576,
        licenseType: 'royalty_free',
        authorName: 'Admin Studio',
        status: 'draft',
      });
    } catch (err: any) {
      alert(`Asset creation failed: ${err.message}`);
    }
  };

  // Feature Flag Toggle
  const handleToggleFlag = async (key: string, current: boolean) => {
    try {
      const updated = await api.updateFeatureFlag(key, { enabled: !current });
      setFeatureFlags((prev) => prev.map((f) => (f.key === key ? updated : f)));
    } catch (err: any) {
      alert(`Flag update failed: ${err.message}`);
    }
  };

  // Report Resolution
  const handleResolveReport = async (id: string, resolution: 'resolved' | 'dismissed') => {
    const notes = prompt(`Resolution notes for this ${resolution} report:`) || '';
    try {
      const updated = await api.resolveReport(id, resolution, notes);
      setReports((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (err: any) {
      alert(`Report action failed: ${err.message}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-gray-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            <Layers className="w-6 h-6 text-indigo-400" />
            Creative Content Admin Studio
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            Enterprise orchestration of creative assets, AI models, remote feature flags, and content moderation.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => loadTabData()}
            className="p-2 text-gray-400 hover:text-white rounded-lg bg-gray-800/80 hover:bg-gray-700 transition"
            title="Refresh View"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {activeTab === 'assets' && (
            <button
              onClick={() => setIsCreateModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm rounded-lg shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              Upload / Ingest Asset
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-800 gap-1 overflow-x-auto">
        <button
          onClick={() => setActiveTab('assets')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition ${
            activeTab === 'assets'
              ? 'border-indigo-500 text-indigo-400'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          <Layers className="w-4 h-4" />
          Creative Catalog
        </button>
        <button
          onClick={() => setActiveTab('ai')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition ${
            activeTab === 'ai'
              ? 'border-indigo-500 text-indigo-400'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          AI Providers & Costs
        </button>
        <button
          onClick={() => setActiveTab('flags')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition ${
            activeTab === 'flags'
              ? 'border-indigo-500 text-indigo-400'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          <Flag className="w-4 h-4" />
          Feature Flags
        </button>
        <button
          onClick={() => setActiveTab('reports')}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition ${
            activeTab === 'reports'
              ? 'border-indigo-500 text-indigo-400'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          Moderation & Reports
          {reports.filter((r) => r.status === 'pending').length > 0 && (
            <span className="px-1.5 py-0.5 text-xs bg-red-500/20 text-red-400 rounded-full font-semibold">
              {reports.filter((r) => r.status === 'pending').length}
            </span>
          )}
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-900/30 border border-red-700 rounded-lg text-sm text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-red-400" />
          {error}
        </div>
      )}

      {/* TAB 1: CREATIVE CATALOG */}
      {activeTab === 'assets' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-gray-900/60 p-3 rounded-lg border border-gray-800">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-gray-500" />
              <input
                type="text"
                placeholder="Search templates, effects, LUTs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadTabData()}
                className="w-full pl-9 pr-3 py-2 bg-gray-800 text-sm rounded-md border border-gray-700 text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="w-full py-2 px-3 bg-gray-800 text-sm rounded-md border border-gray-700 text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="all">All Asset Types</option>
                <option value="template">Templates</option>
                <option value="effect">VFX & Effects</option>
                <option value="transition">Transitions</option>
                <option value="motion_graphics">Motion Graphics</option>
                <option value="sticker">Stickers & Overlays</option>
                <option value="font">Typography & Fonts</option>
                <option value="music">Music Tracks</option>
                <option value="sfx">Sound Effects</option>
                <option value="lut">3D LUTs & Color</option>
              </select>
            </div>
            <div>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full py-2 px-3 bg-gray-800 text-sm rounded-md border border-gray-700 text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="all">All Lifecycle States</option>
                <option value="draft">Draft (Private)</option>
                <option value="review">Under Review</option>
                <option value="published">Published (Public)</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() =>
                  setIsFeaturedFilter((prev) => (prev === true ? undefined : true))
                }
                className={`flex-1 py-2 px-3 rounded-md border text-sm font-medium flex items-center justify-center gap-1.5 transition ${
                  isFeaturedFilter === true
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'
                }`}
              >
                <Star className="w-4 h-4 text-amber-400" />
                Featured Only
              </button>
            </div>
          </div>

          {/* Asset Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="bg-gray-900/80 border border-gray-800 rounded-lg overflow-hidden flex flex-col justify-between hover:border-gray-700 transition"
              >
                <div>
                  {/* Thumbnail / Header */}
                  <div className="h-36 bg-gray-950 flex items-center justify-center relative overflow-hidden border-b border-gray-800">
                    {asset.thumbnailUrl ? (
                      <img
                        src={asset.thumbnailUrl}
                        alt={asset.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-gray-600 flex flex-col items-center">
                        <Layers className="w-10 h-10 mb-1" />
                        <span className="text-xs uppercase tracking-wider">{asset.type}</span>
                      </div>
                    )}
                    <div className="absolute top-2 left-2 flex gap-1">
                      <span className="px-2 py-0.5 text-xs font-semibold rounded bg-gray-900/90 text-gray-200 border border-gray-700">
                        {asset.type.toUpperCase()}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-xs font-semibold rounded border ${
                          asset.status === 'published'
                            ? 'bg-emerald-950/80 text-emerald-400 border-emerald-700'
                            : asset.status === 'review'
                            ? 'bg-amber-950/80 text-amber-400 border-amber-700'
                            : asset.status === 'draft'
                            ? 'bg-blue-950/80 text-blue-400 border-blue-700'
                            : 'bg-rose-950/80 text-rose-400 border-rose-700'
                        }`}
                      >
                        {asset.status.toUpperCase()}
                      </span>
                    </div>
                    {asset.isFeatured && (
                      <div className="absolute top-2 right-2 bg-amber-500/90 text-black px-1.5 py-0.5 rounded text-xs font-bold flex items-center gap-1 shadow">
                        <Star className="w-3 h-3 fill-current" />
                        FEATURED
                      </div>
                    )}
                  </div>

                  {/* Body Content */}
                  <div className="p-4 space-y-2">
                    <h3 className="font-semibold text-white text-base truncate" title={asset.name}>
                      {asset.name}
                    </h3>
                    <p className="text-xs text-gray-400 line-clamp-2 h-8">
                      {asset.description || 'No description provided.'}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {asset.tags?.slice(0, 4).map((tag, idx) => (
                        <span key={idx} className="px-2 py-0.5 text-[11px] bg-gray-800 text-gray-400 rounded">
                          #{tag}
                        </span>
                      ))}
                    </div>
                    <div className="text-[11px] text-gray-500 pt-2 flex justify-between border-t border-gray-800/60">
                      <span>v{asset.version} • {asset.category}</span>
                      <span>{(asset.fileSizeBytes / 1024 / 1024).toFixed(2)} MB</span>
                    </div>
                  </div>
                </div>

                {/* Footer Controls */}
                <div className="p-3 bg-gray-950/60 border-t border-gray-800 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    {asset.status !== 'published' ? (
                      <button
                        onClick={() => handlePublishAsset(asset.id)}
                        className="px-2.5 py-1 text-xs bg-emerald-700 hover:bg-emerald-600 text-white rounded font-medium transition"
                        title="Publish to Users"
                      >
                        Publish
                      </button>
                    ) : (
                      <button
                        onClick={() => handleDisableAsset(asset.id)}
                        className="px-2.5 py-1 text-xs bg-amber-700 hover:bg-amber-600 text-white rounded font-medium transition"
                        title="Disable / Unpublish"
                      >
                        Disable
                      </button>
                    )}
                    <button
                      onClick={() => handleToggleFeature(asset.id)}
                      className={`p-1.5 rounded transition ${
                        asset.isFeatured
                          ? 'text-amber-400 bg-amber-950/40 hover:bg-amber-900/60'
                          : 'text-gray-400 hover:text-white hover:bg-gray-800'
                      }`}
                      title={asset.isFeatured ? 'Unfeature' : 'Feature'}
                    >
                      <Star className={`w-4 h-4 ${asset.isFeatured ? 'fill-current' : ''}`} />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setPreviewAsset(asset)}
                      className="p-1.5 text-gray-400 hover:text-white rounded hover:bg-gray-800 transition"
                      title="Inspect Details"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteAsset(asset.id)}
                      className="p-1.5 text-rose-400 hover:text-rose-300 rounded hover:bg-rose-950/50 transition"
                      title="Safe Delete"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {assets.length === 0 && !loading && (
            <div className="p-12 text-center text-gray-500 bg-gray-900/30 rounded-lg border border-gray-800">
              No creative assets match the selected filters.
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AI PROVIDERS & COSTS */}
      {activeTab === 'ai' && (
        <div className="space-y-6">
          {aiCostAnalytics && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="p-4 bg-gray-900/80 border border-gray-800 rounded-lg">
                <span className="text-xs text-gray-400 uppercase tracking-wider font-semibold">Total Cost (USD)</span>
                <div className="text-2xl font-bold text-white mt-1">
                  ${(aiCostAnalytics.totalCostUsd || 0).toFixed(4)}
                </div>
              </div>
              <div className="p-4 bg-gray-900/80 border border-gray-800 rounded-lg">
                <span className="text-xs text-gray-400 uppercase tracking-wider font-semibold">Total Invocations</span>
                <div className="text-2xl font-bold text-white mt-1">
                  {aiCostAnalytics.totalInvocations || 0}
                </div>
              </div>
              <div className="p-4 bg-gray-900/80 border border-gray-800 rounded-lg">
                <span className="text-xs text-gray-400 uppercase tracking-wider font-semibold">Total Tokens</span>
                <div className="text-2xl font-bold text-indigo-400 mt-1">
                  {(aiCostAnalytics.totalTokens || 0).toLocaleString()}
                </div>
              </div>
              <div className="p-4 bg-gray-900/80 border border-gray-800 rounded-lg">
                <span className="text-xs text-gray-400 uppercase tracking-wider font-semibold">Fallback Redundancy</span>
                <div className="text-2xl font-bold text-emerald-400 mt-1">OPERATIONAL</div>
              </div>
            </div>
          )}

          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <Cpu className="w-5 h-5 text-indigo-400" />
              Active AI Gateways & Tier Configuration
            </h2>
            <div className="space-y-4">
              {aiProviders.map((provider) => (
                <div key={provider.id} className="bg-gray-900/80 border border-gray-800 rounded-lg p-5 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-gray-800 pb-3">
                    <div className="flex items-center gap-3">
                      <h3 className="text-base font-bold text-white">{provider.name}</h3>
                      <span className="px-2 py-0.5 text-xs font-semibold rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                        Priority: #{provider.priority}
                      </span>
                      <span className="px-2 py-0.5 text-xs font-semibold rounded bg-emerald-950 text-emerald-300 border border-emerald-800 uppercase">
                        {provider.status}
                      </span>
                    </div>
                    <div className="text-xs text-gray-400 flex items-center gap-4">
                      <span>Rate Limit: {provider.rateLimitRpm} RPM</span>
                      <span>Timeout: {provider.timeoutMs}ms</span>
                      <span>Retries: {provider.maxRetries}x</span>
                    </div>
                  </div>

                  {/* Models Table */}
                  <div>
                    <h4 className="text-xs uppercase font-bold text-gray-400 tracking-wider mb-2">
                      Registered Models & Rates
                    </h4>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left text-gray-300">
                        <thead className="bg-gray-950/70 text-gray-400 uppercase">
                          <tr>
                            <th className="px-3 py-2">Model ID</th>
                            <th className="px-3 py-2">Capabilities</th>
                            <th className="px-3 py-2">Cost/Call</th>
                            <th className="px-3 py-2">Cost/1k Tokens</th>
                            <th className="px-3 py-2">Credit Price</th>
                            <th className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-800">
                          {provider.models.map((model) => (
                            <tr key={model.id} className="hover:bg-gray-800/40">
                              <td className="px-3 py-2.5 font-medium text-white">{model.name} ({model.id})</td>
                              <td className="px-3 py-2.5">
                                <div className="flex gap-1">
                                  {model.capabilities.map((c) => (
                                    <span key={c} className="px-1.5 py-0.5 bg-gray-800 rounded text-[10px]">
                                      {c}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono">${model.costPerCallUsd.toFixed(4)}</td>
                              <td className="px-3 py-2.5 font-mono">${model.costPer1kTokensUsd.toFixed(5)}</td>
                              <td className="px-3 py-2.5 font-semibold text-amber-400">{model.creditCost} credits</td>
                              <td className="px-3 py-2.5">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${model.enabled ? 'bg-emerald-950 text-emerald-400' : 'bg-rose-950 text-rose-400'}`}>
                                  {model.enabled ? 'ENABLED' : 'DISABLED'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FEATURE FLAGS */}
      {activeTab === 'flags' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <Flag className="w-5 h-5 text-indigo-400" />
              Dynamic Remote Feature Flags
            </h2>
          </div>

          <div className="bg-gray-900/80 border border-gray-800 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left text-gray-300">
                <thead className="bg-gray-950/80 text-gray-400 uppercase text-xs">
                  <tr>
                    <th className="px-4 py-3">Flag Key & Name</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Rollout %</th>
                    <th className="px-4 py-3">Target Roles</th>
                    <th className="px-4 py-3 text-right">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {featureFlags.map((flag) => (
                    <tr key={flag.key} className="hover:bg-gray-800/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{flag.name}</div>
                        <div className="text-xs font-mono text-gray-500">{flag.key}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-400 max-w-xs">{flag.description}</td>
                      <td className="px-4 py-3 font-semibold text-indigo-300">{flag.rolloutPercentage}%</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1">
                          {flag.allowedRoles.map((r) => (
                            <span key={r} className="px-1.5 py-0.5 bg-gray-800 text-gray-300 rounded text-[10px]">
                              {r}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleToggleFlag(flag.key, flag.enabled)}
                          className={`px-3 py-1 text-xs font-semibold rounded-md transition ${
                            flag.enabled
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              : 'bg-gray-800 hover:bg-gray-700 text-gray-400'
                          }`}
                        >
                          {flag.enabled ? 'ACTIVE' : 'OFF'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MODERATION & REPORTS */}
      {activeTab === 'reports' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              Content Violation & Abuse Moderation
            </h2>
            <div className="flex gap-2">
              {(['all', 'pending', 'resolved', 'dismissed'] as const).map((status) => (
                <button
                  key={status}
                  onClick={() => setReportFilter(status)}
                  className={`px-3 py-1.5 text-xs font-medium rounded capitalize transition ${
                    reportFilter === status
                      ? 'bg-indigo-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {reports.map((report) => (
              <div
                key={report.id}
                className="bg-gray-900/80 border border-gray-800 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 text-xs font-semibold rounded uppercase ${
                        report.type === 'copyright'
                          ? 'bg-amber-950 text-amber-400 border border-amber-800'
                          : 'bg-rose-950 text-rose-400 border border-rose-800'
                      }`}
                    >
                      {report.type.replace('_', ' ')}
                    </span>
                    <span className="text-xs text-gray-500 font-mono">
                      Target: {report.targetType} #{report.targetId}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-xs font-semibold rounded uppercase ${
                        report.status === 'pending'
                          ? 'bg-red-500/20 text-red-400'
                          : report.status === 'resolved'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-gray-700 text-gray-300'
                      }`}
                    >
                      {report.status}
                    </span>
                  </div>
                  <p className="text-sm text-gray-200 font-medium">{report.reason}</p>
                  <div className="text-xs text-gray-500">
                    Reported by: {report.reporterUserId} • {new Date(report.createdAt).toLocaleString()}
                    {report.notes && <span className="ml-2 text-indigo-400">Notes: {report.notes}</span>}
                  </div>
                </div>

                {report.status === 'pending' && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleResolveReport(report.id, 'resolved')}
                      className="px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition"
                    >
                      Take Down & Resolve
                    </button>
                    <button
                      onClick={() => handleResolveReport(report.id, 'dismissed')}
                      className="px-3 py-1.5 text-xs font-medium bg-gray-800 hover:bg-gray-700 text-gray-300 rounded transition"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
            {reports.length === 0 && (
              <div className="p-8 text-center text-gray-500 bg-gray-900/30 rounded-lg border border-gray-800">
                No reports found in this status category.
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-800 rounded-xl max-w-lg w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Plus className="w-5 h-5 text-indigo-400" />
              Upload & Ingest New Creative Asset
            </h3>
            <form onSubmit={handleCreateAsset} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Asset Name</label>
                <input
                  type="text"
                  required
                  value={newAsset.name}
                  onChange={(e) => setNewAsset({ ...newAsset, name: e.target.value })}
                  placeholder="e.g. Modern YouTube Outro 4K"
                  className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">Asset Type</label>
                  <select
                    value={newAsset.type}
                    onChange={(e) => setNewAsset({ ...newAsset, type: e.target.value as any })}
                    className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded text-sm text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="template">Template</option>
                    <option value="effect">Effect (VFX)</option>
                    <option value="transition">Transition</option>
                    <option value="motion_graphics">Motion Graphics</option>
                    <option value="sticker">Sticker</option>
                    <option value="font">Font</option>
                    <option value="music">Music</option>
                    <option value="sfx">SFX</option>
                    <option value="lut">3D LUT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">Initial Status</label>
                  <select
                    value={newAsset.status}
                    onChange={(e) => setNewAsset({ ...newAsset, status: e.target.value as any })}
                    className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded text-sm text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="draft">Draft (Safe Ingestion)</option>
                    <option value="review">Review</option>
                    <option value="published">Published</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Category</label>
                <input
                  type="text"
                  value={newAsset.category}
                  onChange={(e) => setNewAsset({ ...newAsset, category: e.target.value })}
                  placeholder="e.g. Vlog, Cinematic, Glitch"
                  className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newAsset.description}
                  onChange={(e) => setNewAsset({ ...newAsset, description: e.target.value })}
                  placeholder="Asset description and usage notes..."
                  className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Tags (Comma-separated)</label>
                <input
                  type="text"
                  value={newAsset.tags}
                  onChange={(e) => setNewAsset({ ...newAsset, tags: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-gray-800">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm font-medium rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded"
                >
                  Save Asset
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INSPECT MODAL */}
      {previewAsset && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-800 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-gray-800 pb-3">
              <h3 className="text-lg font-bold text-white truncate">{previewAsset.name}</h3>
              <button
                onClick={() => setPreviewAsset(null)}
                className="text-gray-400 hover:text-white"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <div>
                <span className="text-gray-500 block text-xs">ID:</span>
                <span className="font-mono text-gray-300">{previewAsset.id}</span>
              </div>
              <div>
                <span className="text-gray-500 block text-xs">Storage Key:</span>
                <span className="font-mono text-gray-300">{previewAsset.storageKey || 'N/A'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-gray-500 block text-xs">Lifecycle State:</span>
                  <span className="font-bold uppercase text-indigo-400">{previewAsset.status}</span>
                </div>
                <div>
                  <span className="text-gray-500 block text-xs">Version:</span>
                  <span className="text-gray-200">v{previewAsset.version}</span>
                </div>
              </div>
              <div>
                <span className="text-gray-500 block text-xs">Description:</span>
                <span className="text-gray-300">{previewAsset.description}</span>
              </div>
              <div>
                <span className="text-gray-500 block text-xs">Author / License:</span>
                <span className="text-gray-300">{previewAsset.authorName} ({previewAsset.licenseType})</span>
              </div>
            </div>
            <div className="flex justify-end pt-3 border-t border-gray-800">
              <button
                onClick={() => setPreviewAsset(null)}
                className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded text-sm"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

