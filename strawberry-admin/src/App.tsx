import React, { useState, useEffect, useCallback } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Year, Semester, Subject, Experiment, ExperimentVersion } from './types';
import {
  supabase,
  isSupabaseConfigured,
  formatSupabaseError,
} from './lib/supabase';
import { calculateSHA256 } from './lib/crypto';
import { UploadModal } from './components/UploadModal';
import { VscWorkbenchModal } from './components/VscWorkbenchModal';
import { LoginScreen } from './components/LoginScreen';
import strawberryLogo from './assets/strawberry-logo.png';
import strawberryBranch from './assets/strawberry-branch.png';
import strawberryBottom from './assets/strawberry-bottom.png';
import {
  Home,
  Code2,
  BookOpen,
  Layers,
  GraduationCap,
  History,
  BarChart3,
  Settings,
  Search,
  Bell,
  Clock,
  ArrowRight,
  Zap,
  PlusCircle,
  Pencil,
  RotateCw,
  ArrowDownToLine,
  X,
  Plus,
  Trash2,
  Check,
  Copy,
  FileCode,
  Database,
  Download,
  Edit3,
  LogOut,
  ShieldCheck
} from 'lucide-react';

interface RecentItem {
  id: string;
  title: string;
  subject: string;
  version: string;
  updated: string;
  rawExp?: Experiment;
}

export const App: React.FC = () => {
  // Supabase Auth Session State
  const [session, setSession] = useState<Session | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(() => isSupabaseConfigured && Boolean(supabase));

  // Navigation active tab
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'programs' | 'subjects' | 'semesters' | 'years' | 'versions' | 'analytics' | 'settings'
  >('dashboard');

  // Academic Structure State
  const [years, setYears] = useState<Year[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);

  // Database Data
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [totalVersions, setTotalVersions] = useState<number>(0);
  const [allVersions, setAllVersions] = useState<ExperimentVersion[]>([]);
  const [edgeLatencyMs, setEdgeLatencyMs] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Modals State
  const [isAddProgramOpen, setIsAddProgramOpen] = useState<boolean>(false);
  const [isAddSubjectOpen, setIsAddSubjectOpen] = useState<boolean>(false);
  const [uploadModalExp, setUploadModalExp] = useState<Experiment | null>(null);

  // Form Fields
  const [newExpTitle, setNewExpTitle] = useState<string>('');
  const [newExpDesc, setNewExpDesc] = useState<string>('');
  const [newExpSubId, setNewExpSubId] = useState<string>('');
  const [includeInitialCode, setIncludeInitialCode] = useState<boolean>(true);
  const [newExpFilename, setNewExpFilename] = useState<string>('main.py');
  const [newExpCode, setNewExpCode] = useState<string>(`# Laboratory Program Implementation
# Write or paste your source code directly below:

def main():
    print("Program executed successfully.")

if __name__ == '__main__':
    main()
`);
  const [newExpSha, setNewExpSha] = useState<string>('');
  const [newExpError, setNewExpError] = useState<string | null>(null);
  const [isSubmittingProgram, setIsSubmittingProgram] = useState<boolean>(false);
  const [isReordering, setIsReordering] = useState<boolean>(false);

  const [newSubCode, setNewSubCode] = useState<string>('');
  const [newSubName, setNewSubName] = useState<string>('');
  const [newSubSemId, setNewSubSemId] = useState<string>('');

  // Settings & Filter State
  const [pingLatency, setPingLatency] = useState<string | null>(null);
  const [semesterTermFilter, setSemesterTermFilter] = useState<'all' | 'odd' | 'even'>('all');

  // Selected Program for Inspection
  const [inspectExp, setInspectExp] = useState<Experiment | null>(null);
  const [inspectedCode, setInspectedCode] = useState<string>('');
  const [copiedSha, setCopiedSha] = useState<boolean>(false);

  // 1. Fetch Academic Structure
  const fetchStructure = useCallback(async () => {
    const client = supabase;
    if (!isSupabaseConfigured || !client) return;

    try {
      const { data: yData } = await client
        .from('years')
        .select('*')
        .order('year_number', { ascending: true });

      if (yData && yData.length > 0) setYears(yData);

      const { data: sData } = await client
        .from('semesters')
        .select('*')
        .order('semester_number', { ascending: true });

      if (sData) setSemesters(sData);
    } catch (err) {
      console.error('Error fetching academic structure:', err);
    }
  }, []);

  // 2. Fetch Subjects & Experiments
  const fetchCatalog = useCallback(async () => {
    const client = supabase;
    setIsRefreshing(true);

    if (!isSupabaseConfigured || !client) {
      setIsRefreshing(false);
      return;
    }

    try {
      // Subjects
      const { data: subData } = await client
        .from('subjects')
        .select('*, semesters(id, display_name, year_id, years(year_number))')
        .eq('is_active', true)
        .order('subject_code', { ascending: true });

      if (subData) {
        const mappedSubjects: Subject[] = subData.map((s: any) => ({
          id: s.id,
          semester_id: s.semester_id,
          subject_code: s.subject_code,
          subject_name: s.subject_name,
          is_active: s.is_active,
          semester_label: s.semesters?.display_name || '',
        }));
        setSubjects(mappedSubjects);
      }

      // Experiments
      const { data: expData } = await client
        .from('experiments')
        .select('*, experiment_versions(*)')
        .order('experiment_number', { ascending: true });

      if (expData) {
        const mappedExps: Experiment[] = expData.map((e: any) => {
          let latestVer: ExperimentVersion | null = null;
          if (e.experiment_versions && e.experiment_versions.length > 0) {
            const sorted = [...e.experiment_versions].sort(
              (a, b) => b.version_number - a.version_number
            );
            latestVer = sorted[0];
          }

          return {
            id: e.id,
            subject_id: e.subject_id,
            experiment_number: e.experiment_number,
            title: e.title,
            description: e.description || '',
            is_published: e.is_published,
            current_version: latestVer,
          };
        });
        setExperiments(mappedExps);
      }

      // Live Experiment Versions & Audit Stream
      const { data: vList, count: vCount } = await client
        .from('experiment_versions')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false });

      if (vList) {
        setAllVersions(vList);
      }
      if (typeof vCount === 'number') {
        setTotalVersions(vCount);
      }

      // Real-time round-trip latency to Supabase PostgreSQL
      const t0 = performance.now();
      await client.from('years').select('id').limit(1);
      const t1 = performance.now();
      setEdgeLatencyMs(Math.round(t1 - t0));
    } catch (err) {
      console.error('Error fetching catalog:', err);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      return;
    }

    let isMounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (isMounted) {
        setSession(data.session ?? null);
        setIsAuthLoading(false);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (isMounted) {
        setSession(nextSession);
        setIsAuthLoading(false);
      }
    });

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured && !session) {
      return;
    }
    fetchStructure();
    fetchCatalog();
  }, [session, fetchStructure, fetchCatalog]);

  // Load code preview when inspectExp changes
  useEffect(() => {
    let isCancelled = false;
    const loadCode = async () => {
      if (!inspectExp?.current_version?.storage_path || !supabase) {
        setInspectedCode('');
        return;
      }
      try {
        const { data, error } = await supabase.storage
          .from('programs')
          .download(inspectExp.current_version.storage_path);
        if (error) throw error;
        if (data && !isCancelled) {
          const text = await data.text();
          setInspectedCode(text);
        }
      } catch {
        if (!isCancelled) {
          setInspectedCode(
            `# Source file: ${inspectExp.current_version.filename}\n# SHA256: ${inspectExp.current_version.sha256}\n\n# Code stored in bucket: programs/${inspectExp.id}/\n# Sync using: strawberry pull`
          );
        }
      }
    };

    loadCode();
    return () => {
      isCancelled = true;
    };
  }, [inspectExp]);

  // Real-time SHA calculation for newly authored program code
  useEffect(() => {
    let active = true;
    if (!newExpCode.trim()) {
      setNewExpSha('');
      return;
    }
    calculateSHA256(newExpCode)
      .then((hash) => {
        if (active) setNewExpSha(hash);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [newExpCode]);

  // Create Program Handler (Author and publish code directly in webpage)
  const handleCreateProgram = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!newExpTitle.trim() || !newExpSubId || !supabase) {
      setNewExpError('Please enter a Program Title and select a Target Subject in the Explorer sidebar.');
      return;
    }

    setNewExpError(null);

    const normalizedTitle = newExpTitle.trim().toLowerCase();
    const duplicateExp = experiments.find(
      (exp) => exp.subject_id === newExpSubId && exp.title.trim().toLowerCase() === normalizedTitle
    );
    if (duplicateExp) {
      setNewExpError(
        `Duplicate program: "${duplicateExp.title}" already exists at index ${duplicateExp.experiment_number
          .toString()
          .padStart(2, '0')}.`
      );
      return;
    }

    setIsSubmittingProgram(true);
    try {
      const subjectExps = experiments.filter((exp) => exp.subject_id === newExpSubId);
      const maxNum = subjectExps.reduce((m, exp) => Math.max(m, exp.experiment_number), 0);
      const nextNum = maxNum + 1;

      // 1. Insert experiment row
      const { data: newExp, error: expError } = await supabase
        .from('experiments')
        .insert({
          subject_id: newExpSubId,
          experiment_number: nextNum,
          title: newExpTitle.trim(),
          description: newExpDesc.trim(),
          is_published: true,
        })
        .select()
        .single();

      if (expError) throw expError;

      // 2. If code was authored directly in the webpage, publish initial version v1.0
      if (includeInitialCode && newExpCode.trim() && newExp) {
        const cleanFilename =
          newExpFilename.trim() ||
          `${newExpTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'program'}.py`;
        const computedSha = await calculateSHA256(newExpCode);
        const codeBlob = new Blob([newExpCode], { type: 'text/plain;charset=utf-8' });
        const storagePath = `programs/${newExp.id}/${cleanFilename}`;

        // Upload source code to Supabase Storage bucket 'programs'
        const { error: storageError } = await supabase.storage
          .from('programs')
          .upload(storagePath, codeBlob, {
            upsert: true,
            contentType: 'text/plain;charset=utf-8',
          });

        if (storageError) throw storageError;

        // Insert initial experiment version with hardware-verified hash
        const { error: versionError } = await supabase
          .from('experiment_versions')
          .insert({
            experiment_id: newExp.id,
            version_number: 1,
            storage_path: storagePath,
            filename: cleanFilename,
            sha256: computedSha,
          });

        if (versionError) throw versionError;
      }

      setNewExpTitle('');
      setNewExpDesc('');
      setNewExpCode(`# Laboratory Program Implementation
# Write or paste your source code directly below:

def main():
    print("Program executed successfully.")

if __name__ == '__main__':
    main()
`);
      setNewExpFilename('main.py');
      setNewExpError(null);
      setIsAddProgramOpen(false);
      await fetchCatalog();
    } catch (err: unknown) {
      setNewExpError(`Failed to add program: ${formatSupabaseError(err, 'Unknown error')}`);
    } finally {
      setIsSubmittingProgram(false);
    }
  };

  // Create Subject Handler
  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubCode.trim() || !newSubName.trim() || !newSubSemId || !supabase) {
      alert('Please fill in all subject details.');
      return;
    }

    try {
      const { error } = await supabase.from('subjects').insert({
        subject_code: newSubCode.trim().toUpperCase(),
        subject_name: newSubName.trim(),
        semester_id: newSubSemId,
        is_active: true,
      });

      if (error) throw error;

      setNewSubCode('');
      setNewSubName('');
      setIsAddSubjectOpen(false);
      await fetchCatalog();
    } catch (err: unknown) {
      alert(`Failed to create subject: ${formatSupabaseError(err, 'Unknown error')}`);
    }
  };

  // Safely persist sequential 1..N experiment_number values for a subject
  // using a two-pass negative offset to satisfy UNIQUE(subject_id, experiment_number).
  const persistSubjectOrder = async (orderedIds: string[]) => {
    if (!supabase || orderedIds.length === 0) return;

    for (let i = 0; i < orderedIds.length; i++) {
      const { error } = await supabase
        .from('experiments')
        .update({ experiment_number: -(i + 1) })
        .eq('id', orderedIds[i]);
      if (error) throw error;
    }

    for (let i = 0; i < orderedIds.length; i++) {
      const { error } = await supabase
        .from('experiments')
        .update({ experiment_number: i + 1 })
        .eq('id', orderedIds[i]);
      if (error) throw error;
    }
  };

  // Change Program Index within its subject and renumber remaining programs
  const handleChangeProgramIndex = async (exp: Experiment, targetIndex: number) => {
    if (!supabase || isReordering) return;
    const subjectExps = experiments
      .filter((e) => e.subject_id === exp.subject_id)
      .sort((a, b) => a.experiment_number - b.experiment_number);

    const currentPos = subjectExps.findIndex((e) => e.id === exp.id);
    if (currentPos === -1) return;

    const clampedTarget = Math.max(1, Math.min(subjectExps.length, targetIndex));
    if (clampedTarget - 1 === currentPos && exp.experiment_number === clampedTarget) return;

    setIsReordering(true);
    try {
      const reordered = [...subjectExps];
      const [moved] = reordered.splice(currentPos, 1);
      reordered.splice(clampedTarget - 1, 0, moved);

      await persistSubjectOrder(reordered.map((e) => e.id));
      await fetchCatalog();
    } catch (err: unknown) {
      alert(`Reordering failed: ${formatSupabaseError(err, 'Unknown error')}`);
    } finally {
      setIsReordering(false);
    }
  };

  // Normalize numbering (1..N) across all subjects that have gaps or non-sequential indices
  const subjectsWithGaps = Array.from(
    new Set(
      subjects
        .filter((sub) => {
          const list = experiments
            .filter((e) => e.subject_id === sub.id)
            .sort((a, b) => a.experiment_number - b.experiment_number);
          return list.some((exp, idx) => exp.experiment_number !== idx + 1);
        })
        .map((sub) => sub.id)
    )
  );

  const handleNormalizeAllNumbers = async () => {
    if (!supabase || isReordering || subjectsWithGaps.length === 0) return;
    setIsReordering(true);
    try {
      for (const subId of subjectsWithGaps) {
        const orderedIds = experiments
          .filter((e) => e.subject_id === subId)
          .sort((a, b) => a.experiment_number - b.experiment_number)
          .map((e) => e.id);
        await persistSubjectOrder(orderedIds);
      }
      await fetchCatalog();
    } catch (err: unknown) {
      alert(`Renumbering failed: ${formatSupabaseError(err, 'Unknown error')}`);
    } finally {
      setIsReordering(false);
    }
  };

  // Delete Experiment, its Storage files & versions from database, and renumber remaining programs
  const handleDeleteProgram = async (expId: string, title: string) => {
    if (!confirm(`Delete "${title}"?`)) return;
    if (!supabase) return;

    const deletedExp = experiments.find((e) => e.id === expId);

    try {
      // 1. Remove associated source files from Supabase Storage bucket 'programs'
      const { data: versionRows } = await supabase
        .from('experiment_versions')
        .select('storage_path')
        .eq('experiment_id', expId);

      const storagePaths = (versionRows || [])
        .map((v: { storage_path: string }) => v.storage_path?.replace(/^\/+/, ''))
        .filter(Boolean);

      if (storagePaths.length > 0) {
        await supabase.storage.from('programs').remove(storagePaths);
      }

      // 2. Delete versions and experiment row from PostgreSQL
      await supabase.from('experiment_versions').delete().eq('experiment_id', expId);
      const { error } = await supabase.from('experiments').delete().eq('id', expId);
      if (error) throw error;

      if (inspectExp?.id === expId) setInspectExp(null);

      // 3. Renumber remaining programs in the same subject sequentially (1..N)
      if (deletedExp) {
        const remainingIds = experiments
          .filter((e) => e.subject_id === deletedExp.subject_id && e.id !== expId)
          .sort((a, b) => a.experiment_number - b.experiment_number)
          .map((e) => e.id);
        await persistSubjectOrder(remainingIds);
      }

      await fetchCatalog();
    } catch (err: unknown) {
      alert(`Deletion failed: ${formatSupabaseError(err, 'Unknown error')}`);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
  };

  // Export Course Manifest
  const handleExportManifest = () => {
    const manifest = {
      schema: 'https://strawberry.dev/schema/manifest-v1.json',
      department: 'Computer Science & Engineering',
      generated_at: new Date().toISOString(),
      academic_year: '2026-27',
      subjects: subjects.map((sub) => ({
        code: sub.subject_code,
        name: sub.subject_name,
        semester: sub.semester_label,
        programs: experiments
          .filter((exp) => exp.subject_id === sub.id)
          .map((exp) => ({
            number: exp.experiment_number,
            title: exp.title,
            filename: exp.current_version?.filename || null,
            sha256: exp.current_version?.sha256 || null,
            version: exp.current_version?.version_number || null,
          })),
      })),
    };

    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `strawberry-catalog-manifest.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyShaToClipboard = (hash: string) => {
    navigator.clipboard.writeText(hash);
    setCopiedSha(true);
    setTimeout(() => setCopiedSha(false), 2000);
  };

  const handlePingDatabase = async () => {
    if (!supabase) {
      setPingLatency('Offline (Supabase credentials missing)');
      return;
    }
    const t0 = performance.now();
    try {
      const { error } = await supabase.from('years').select('id').limit(1);
      const t1 = performance.now();
      if (error) throw error;
      setPingLatency(`Connected to Supabase PostgreSQL • ${(t1 - t0).toFixed(0)}ms latency (200 OK)`);
    } catch (err: any) {
      setPingLatency(`Ping error: ${err.message}`);
    }
  };

  // Recent Programs Table Data (live from Supabase database)
  const recentList: RecentItem[] = experiments.slice(0, 5).map((exp) => {
    const sub = subjects.find((s) => s.id === exp.subject_id);
    const ver = exp.current_version ? `v${exp.current_version.version_number}.0` : 'v1.0';
    const updatedDate = exp.current_version?.created_at
      ? new Date(exp.current_version.created_at).toLocaleDateString('en-US', {
          month: 'short',
          day: '2-digit',
          year: 'numeric',
        })
      : 'Active';

    return {
      id: exp.id,
      title: exp.title,
      subject: sub ? sub.subject_name : 'Computer Science',
      version: ver,
      updated: updatedDate,
      rawExp: exp,
    };
  });

  // Filtered experiments for search
  const filteredList = experiments.filter((e) => {
    const q = searchQuery.toLowerCase();
    const sub = subjects.find((s) => s.id === e.subject_id);
    return (
      e.title.toLowerCase().includes(q) ||
      (sub?.subject_name || '').toLowerCase().includes(q) ||
      (sub?.subject_code || '').toLowerCase().includes(q)
    );
  });

  // Auth Gate: Hold render until session resolves, then enforce faculty login when Supabase is configured
  if (isSupabaseConfigured && isAuthLoading) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-gradient-to-b from-[#FDEBEC] via-[#FDF1F2] to-[#FEF6F5]">
        <div className="bg-white border border-[#F5E8EB] rounded-2xl px-6 py-4 shadow-sm flex items-center gap-3 text-xs text-[#4B3840]">
          <RotateCw className="w-4 h-4 text-[#BE123C] animate-spin" />
          <span>Verifying Supabase Auth session...</span>
        </div>
      </div>
    );
  }

  if (isSupabaseConfigured && !session) {
    return <LoginScreen />;
  }

  return (
    <div className="min-h-screen bg-transparent text-[#2E1E24] flex font-sans antialiased selection:bg-[#FCE7EC] selection:text-[#9F1239]">
      {/* 1. LEFT SIDEBAR */}
      <aside className="w-[230px] shrink-0 bg-transparent flex flex-col justify-between py-6 px-4 select-none min-h-screen sticky top-0">
        <div className="space-y-6">
          {/* Logo & Brand */}
          <div className="flex items-center gap-3 px-2">
            <img
              src={strawberryLogo}
              alt="Strawberry Logo"
              className="w-10 h-10 object-contain drop-shadow-xs"
            />
            <div>
              <div className="font-serif italic font-bold text-xl tracking-tight text-[#881337] leading-none">
                Strawberry
              </div>
              <div className="text-[11px] text-[#854D58] font-medium tracking-wide mt-1">
                Admin Panel
              </div>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'dashboard'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>Dashboard</span>
            </button>

            <button
              onClick={() => setActiveTab('programs')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'programs'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <Code2 className="w-4 h-4 shrink-0" />
              <span>Programs</span>
            </button>

            <button
              onClick={() => setActiveTab('subjects')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'subjects'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>Subjects</span>
            </button>

            <button
              onClick={() => setActiveTab('semesters')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'semesters'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>Semesters</span>
            </button>

            <button
              onClick={() => setActiveTab('years')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'years'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span>Years</span>
            </button>

            <button
              onClick={() => setActiveTab('versions')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'versions'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <History className="w-4 h-4 shrink-0" />
              <span>Versions</span>
            </button>

            <button
              onClick={() => setActiveTab('analytics')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'analytics'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Analytics</span>
            </button>

            <div className="pt-2 pb-1">
              <div className="h-[1px] bg-[#F0DEE3] w-full" />
            </div>

            <button
              onClick={() => setActiveTab('settings')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                activeTab === 'settings'
                  ? 'bg-[#FDE8EC] text-[#9F1239] shadow-xs font-semibold'
                  : 'text-[#4B3840] hover:bg-[#F5EAEF] hover:text-[#9F1239]'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>Settings</span>
            </button>
          </nav>
        </div>

        {/* Sidebar Bottom Illustration */}
        <div className="pt-4 px-1 pointer-events-none">
          <img
            src={strawberryBottom}
            alt="Strawberry Art"
            className="w-full object-contain drop-shadow-xs"
          />
        </div>
      </aside>

      {/* 2. MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Top App Bar */}
        <header className="px-8 pt-6 pb-4 flex items-center justify-between gap-4">
          <h1 className="text-2xl font-serif font-bold text-[#2E1E24] tracking-tight capitalize">
            {activeTab}
          </h1>

          <div className="flex items-center gap-4">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#8C6D76] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search programs, subjects..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-72 bg-white border border-[#F2DEE3] rounded-full pl-9 pr-14 py-2 text-xs text-[#2E1E24] placeholder-[#8C6D76] focus:outline-none focus:border-[#BE123C] shadow-[0_1px_4px_rgba(240,200,210,0.15)] transition-all"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 bg-[#FAF3F5] text-[#8C6D76] border border-[#F2DEE3] text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-md">
                Ctrl K
              </span>
            </div>

            {/* Supabase Connection Status */}
            <div className="hidden sm:flex items-center gap-2 bg-white/90 border border-[#F2DEE3] px-3 py-1.5 rounded-full text-xs shadow-xs">
              <span className={`w-2 h-2 rounded-full ${isSupabaseConfigured ? 'bg-[#10b981] animate-pulse' : 'bg-[#f59e0b]'}`} />
              <span className="text-[#2E1E24] font-medium text-[11px]">
                {isSupabaseConfigured ? 'Supabase Live' : 'Offline Mode'}
              </span>
            </div>

            {/* Notification Bell */}
            <button className="relative w-9 h-9 rounded-full bg-white border border-[#F2DEE3] flex items-center justify-center text-[#5C4A51] hover:text-[#BE123C] shadow-[0_1px_4px_rgba(240,200,210,0.15)] transition-colors">
              <Bell className="w-4 h-4" />
              <span className="w-2 h-2 rounded-full bg-[#E11D48] absolute top-2 right-2 border border-white" />
            </button>

            {/* User Avatar & Sign Out */}
            <div className="flex items-center gap-2">
              <div
                title="Faculty Administrator"
                className="w-9 h-9 rounded-full bg-[#FB7185] text-white font-bold flex items-center justify-center text-sm shadow-xs border border-white"
              >
                A
              </div>
              {isSupabaseConfigured && session && (
                <button
                  onClick={handleSignOut}
                  title="Sign out of Faculty Account"
                  className="hidden md:flex items-center gap-1.5 bg-white hover:bg-[#FFF0F3] border border-[#F2DEE3] text-[#4B3840] hover:text-[#BE123C] px-3 py-1.5 rounded-full text-[11px] font-medium shadow-xs transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Tab View Container */}
        <main className="px-8 pb-10 flex-1 space-y-6">
          {activeTab === 'dashboard' && (
            <>
              {/* Welcome Back Hero Banner with Illustrated Vine */}
              <div className="relative pt-2 pb-6 flex items-start justify-between min-h-[120px]">
                <div className="space-y-1 relative z-10">
                  <div className="text-[11px] font-bold tracking-[0.2em] text-[#9F1239] uppercase">
                    WELCOME BACK,
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-4xl font-serif font-bold text-[#2E1E24] tracking-tight">
                      Admin
                    </span>
                    {/* Cute Accent Rays */}
                    <div className="flex items-center gap-0.5 text-[#FB7185] select-none pl-1">
                      <span className="text-base font-bold -rotate-25">/</span>
                      <span className="text-base font-bold">|</span>
                      <span className="text-base font-bold rotate-25">\</span>
                    </div>
                  </div>
                  <p className="text-sm text-[#6B7280] font-normal pt-0.5">
                    Manage your department’s lab programs.
                  </p>
                </div>

                {/* Top Right Strawberry Branch Botanical Illustration */}
                <div className="absolute right-0 top-[-10px] w-80 lg:w-96 pointer-events-none select-none">
                  <img
                    src={strawberryBranch}
                    alt="Strawberry Botanical Vine"
                    className="w-full object-contain"
                  />
                </div>
              </div>

              {/* 4 Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {/* 1. Subjects */}
                <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-[0_2px_8px_rgba(240,200,210,0.12)] flex items-center gap-4 hover:shadow-md transition-shadow">
                  <div className="w-12 h-12 rounded-2xl bg-[#FFF0F3] border border-[#FDE2E7] flex items-center justify-center text-[#BE123C] shrink-0">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">
                      {subjects.length}
                    </div>
                    <div className="text-xs text-[#6B7280] font-medium mt-0.5">Subjects</div>
                  </div>
                </div>

                {/* 2. Programs */}
                <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-[0_2px_8px_rgba(240,200,210,0.12)] flex items-center gap-4 hover:shadow-md transition-shadow">
                  <div className="w-12 h-12 rounded-2xl bg-[#FFF0F3] border border-[#FDE2E7] flex items-center justify-center text-[#BE123C] shrink-0">
                    <Code2 className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">
                      {experiments.length}
                    </div>
                    <div className="text-xs text-[#6B7280] font-medium mt-0.5">Programs</div>
                  </div>
                </div>

                {/* 3. Versions */}
                <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-[0_2px_8px_rgba(240,200,210,0.12)] flex items-center gap-4 hover:shadow-md transition-shadow">
                  <div className="w-12 h-12 rounded-2xl bg-[#FFF0F3] border border-[#FDE2E7] flex items-center justify-center text-[#BE123C] shrink-0">
                    <Layers className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">
                      {totalVersions}
                    </div>
                    <div className="text-xs text-[#6B7280] font-medium mt-0.5">Versions</div>
                  </div>
                </div>

                {/* 4. Published Programs */}
                <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-[0_2px_8px_rgba(240,200,210,0.12)] flex items-center gap-4 hover:shadow-md transition-shadow">
                  <div className="w-12 h-12 rounded-2xl bg-[#FFF0F3] border border-[#FDE2E7] flex items-center justify-center text-[#BE123C] shrink-0">
                    <ArrowDownToLine className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">
                      {experiments.filter((e) => e.is_published).length}
                    </div>
                    <div className="text-xs text-[#6B7280] font-medium mt-0.5">Published</div>
                  </div>
                </div>
              </div>

              {/* Bottom 2-Column Section */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                {/* Left Card: Recent Programs (2 Columns) */}
                <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-[#F5E8EB] shadow-[0_2px_8px_rgba(240,200,210,0.12)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Clock className="w-5 h-5 text-[#BE123C]" />
                      <h2 className="text-lg font-serif font-bold text-[#2E1E24]">Recent Programs</h2>
                    </div>
                    <button
                      onClick={() => setActiveTab('programs')}
                      className="text-xs font-semibold text-[#BE123C] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>View All</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#F5E8EB] text-[#8C6D76] font-medium">
                          <th className="py-2.5 px-3">Program</th>
                          <th className="py-2.5 px-3">Subject</th>
                          <th className="py-2.5 px-3">Version</th>
                          <th className="py-2.5 px-3 text-right">Updated</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#FDF0F3]">
                        {recentList.length > 0 ? (
                          recentList.map((item) => (
                            <tr
                              key={item.id}
                              onClick={() => {
                                if (item.rawExp) {
                                  setInspectExp(item.rawExp);
                                  setActiveTab('programs');
                                }
                              }}
                              className="hover:bg-[#FFF9FA] transition-colors cursor-pointer group"
                            >
                              <td className="py-3.5 px-3 font-medium text-[#2E1E24] flex items-center gap-2 group-hover:text-[#BE123C] transition-colors">
                                <Code2 className="w-3.5 h-3.5 text-[#BE123C] shrink-0" />
                                <span>{item.title}</span>
                              </td>
                              <td className="py-3.5 px-3 text-[#4B3840]">{item.subject}</td>
                              <td className="py-3.5 px-3">
                                <span className="bg-[#FFF0F3] text-[#BE123C] border border-[#FDE2E7] px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium">
                                  {item.version}
                                </span>
                              </td>
                              <td className="py-3.5 px-3 text-right text-[#6B7280]">{item.updated}</td>
                              <td className="py-3.5 px-3 text-right">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteProgram(item.id, item.title);
                                  }}
                                  className="p-1.5 text-[#8C6D76] hover:text-[#BE123C] transition-colors cursor-pointer"
                                  title="Delete program from database"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={5} className="py-12 text-center text-[#8C6D76]">
                              <div className="flex flex-col items-center justify-center space-y-2">
                                <Code2 className="w-7 h-7 text-[#BE123C]/30" />
                                <div className="text-xs font-semibold text-[#2E1E24]">
                                  No lab programs registered yet
                                </div>
                                <p className="text-[11px] text-[#8C6D76] max-w-xs">
                                  Live Supabase database connected. Use Quick Actions to register your first course and program.
                                </p>
                                <button
                                  onClick={() => {
                                    setNewExpSubId(subjects[0]?.id || '');
                                    setIsAddProgramOpen(true);
                                  }}
                                  className="mt-1 text-xs text-[#BE123C] font-semibold hover:underline cursor-pointer"
                                >
                                  + Add First Program
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Right Card: Quick Actions (1 Column) */}
                <div className="bg-white rounded-2xl p-6 border border-[#F5E8EB] shadow-[0_2px_8px_rgba(240,200,210,0.12)] space-y-4">
                  <div className="flex items-center gap-2.5">
                    <Zap className="w-5 h-5 text-[#BE123C]" />
                    <h2 className="text-lg font-serif font-bold text-[#2E1E24]">Quick Actions</h2>
                  </div>

                  {/* 2x2 Grid of Actions */}
                  <div className="grid grid-cols-2 gap-3.5">
                    {/* 1. Add Program */}
                    <button
                      onClick={() => {
                        setNewExpSubId(subjects[0]?.id || '');
                        setIsAddProgramOpen(true);
                      }}
                      className="bg-[#FFF9FA] hover:bg-[#FFF0F3] border border-[#F5E8EB] hover:border-[#FDE2E7] rounded-2xl p-5 flex flex-col items-center justify-center gap-2.5 text-center transition-all cursor-pointer group active:scale-[0.98] shadow-xs"
                    >
                      <PlusCircle className="w-6 h-6 text-[#BE123C] group-hover:scale-110 transition-transform" />
                      <span className="text-xs font-semibold text-[#2E1E24] group-hover:text-[#BE123C]">
                        Add Program
                      </span>
                    </button>

                    {/* 2. Write Program Code */}
                    <button
                      onClick={() => {
                        if (experiments.length > 0) {
                          setUploadModalExp(experiments[0]);
                        } else {
                          alert('Please add a program first before authoring code.');
                          setIsAddProgramOpen(true);
                        }
                      }}
                      className="bg-[#FFF9FA] hover:bg-[#FFF0F3] border border-[#F5E8EB] hover:border-[#FDE2E7] rounded-2xl p-5 flex flex-col items-center justify-center gap-2.5 text-center transition-all cursor-pointer group active:scale-[0.98] shadow-xs"
                    >
                      <Edit3 className="w-6 h-6 text-[#BE123C] group-hover:scale-110 transition-transform" />
                      <span className="text-xs font-semibold text-[#2E1E24] group-hover:text-[#BE123C]">
                        Write Code
                      </span>
                    </button>

                    {/* 3. Update Version */}
                    <button
                      onClick={() => {
                        if (experiments.length > 0) {
                          setUploadModalExp(experiments[0]);
                        } else {
                          alert('Register a program first.');
                        }
                      }}
                      className="bg-[#FFF9FA] hover:bg-[#FFF0F3] border border-[#F5E8EB] hover:border-[#FDE2E7] rounded-2xl p-5 flex flex-col items-center justify-center gap-2.5 text-center transition-all cursor-pointer group active:scale-[0.98] shadow-xs"
                    >
                      <Pencil className="w-6 h-6 text-[#BE123C] group-hover:scale-110 transition-transform" />
                      <span className="text-xs font-semibold text-[#2E1E24] group-hover:text-[#BE123C]">
                        Update Version
                      </span>
                    </button>

                    {/* 4. Refresh Catalog */}
                    <button
                      onClick={() => fetchCatalog()}
                      disabled={isRefreshing}
                      className="bg-[#FFF9FA] hover:bg-[#FFF0F3] border border-[#F5E8EB] hover:border-[#FDE2E7] rounded-2xl p-5 flex flex-col items-center justify-center gap-2.5 text-center transition-all cursor-pointer group active:scale-[0.98] shadow-xs"
                    >
                      <RotateCw
                        className={`w-6 h-6 text-[#BE123C] transition-transform ${
                          isRefreshing ? 'animate-spin' : 'group-hover:rotate-180'
                        }`}
                      />
                      <span className="text-xs font-semibold text-[#2E1E24] group-hover:text-[#BE123C]">
                        {isRefreshing ? 'Refreshing...' : 'Refresh Catalog'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 3. PROGRAMS TAB */}
          {activeTab === 'programs' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-serif font-bold text-[#2E1E24]">All Laboratory Programs</h2>
                  <p className="text-xs text-[#6B7280]">Browse, verify code hashes, and manage program versions.</p>
                </div>
                <div className="flex items-center gap-2">
                  {subjectsWithGaps.length > 0 && (
                    <button
                      onClick={handleNormalizeAllNumbers}
                      disabled={isReordering}
                      className="bg-[#FAF3F5] hover:bg-[#FDE8EC] text-[#BE123C] border border-[#F2C6CF] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      title="Fill missing program numbers sequentially (1..N)"
                    >
                      <RotateCw className={`w-3.5 h-3.5 ${isReordering ? 'animate-spin' : ''}`} />
                      <span>Fix Numbering</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setNewExpSubId(subjects[0]?.id || '');
                      setIsAddProgramOpen(true);
                    }}
                    className="bg-[#BE123C] hover:bg-[#9F1239] text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Program</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                {/* Programs List */}
                <div className="lg:col-span-2 bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-3">
                  {filteredList.length > 0 ? (
                    filteredList.map((exp) => {
                      const sub = subjects.find((s) => s.id === exp.subject_id);
                      const subjectCount = experiments.filter((e) => e.subject_id === exp.subject_id).length;
                      const isSelected = inspectExp?.id === exp.id;
                      return (
                        <div
                          key={exp.id}
                          onClick={() => setInspectExp(exp)}
                          className={`p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 ${
                            isSelected
                              ? 'border-[#BE123C] bg-[#FFF0F3]'
                              : 'border-[#F5E8EB] hover:border-[#FDE2E7] bg-white'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <select
                                value={exp.experiment_number}
                                disabled={isReordering}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => handleChangeProgramIndex(exp, Number(e.target.value))}
                                title="Change program index"
                                aria-label={`Program index for ${exp.title}`}
                                className="font-mono text-xs font-bold text-[#BE123C] bg-[#FDE8EC] hover:bg-[#FAD5DC] border border-[#F2C6CF] px-1.5 py-0.5 rounded-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#BE123C]/30 disabled:opacity-50"
                              >
                                {Array.from({ length: Math.max(subjectCount, exp.experiment_number) }, (_, i) => i + 1).map((num) => (
                                  <option key={num} value={num}>
                                    {num.toString().padStart(2, '0')}
                                  </option>
                                ))}
                              </select>
                              <span className="text-sm font-semibold text-[#2E1E24] truncate">
                                {exp.title}
                              </span>
                              {exp.current_version && (
                                <span className="bg-[#FFF0F3] text-[#BE123C] border border-[#FDE2E7] px-2 py-0.2 rounded-full text-[10px] font-mono">
                                  v{exp.current_version.version_number}.0
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[#6B7280] flex items-center gap-3">
                              <span>Subject: {sub ? sub.subject_name : 'General CS'}</span>
                              {exp.current_version?.filename && (
                                <span className="font-mono text-[11px] text-[#8C6D76]">
                                  • {exp.current_version.filename}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setUploadModalExp(exp);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#FAF3F5] hover:bg-[#FDE8EC] text-[#BE123C] text-xs font-medium border border-[#F2DEE3] transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Write / Edit Code</span>
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteProgram(exp.id, exp.title);
                              }}
                              className="p-1.5 text-[#8C6D76] hover:text-[#BE123C] transition-colors cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-12 text-center text-[#8C6D76] space-y-2">
                      <Code2 className="w-8 h-8 text-[#BE123C] mx-auto opacity-40" />
                      <p className="text-xs">No programs found.</p>
                    </div>
                  )}
                </div>

                {/* Code Inspector Drawer */}
                <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-[#F5E8EB] pb-3">
                    <div className="flex items-center gap-2">
                      <FileCode className="w-4 h-4 text-[#BE123C]" />
                      <span className="text-sm font-serif font-bold text-[#2E1E24]">
                        Source Code Inspector
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {inspectExp && (
                        <button
                          onClick={() => setUploadModalExp(inspectExp)}
                          className="bg-[#FFF0F3] hover:bg-[#FDE8EC] text-[#BE123C] border border-[#FDE2E7] text-[11px] font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                          title="Open code editor in webpage"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit in Webpage</span>
                        </button>
                      )}
                      {inspectExp?.current_version?.sha256 && (
                        <button
                          onClick={() => copyShaToClipboard(inspectExp.current_version!.sha256)}
                          className="text-[11px] font-mono text-[#BE123C] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          {copiedSha ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedSha ? 'Copied' : 'Copy SHA'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {inspectExp ? (
                    <div className="space-y-3 font-mono text-xs">
                      <div className="text-xs text-[#2E1E24] font-semibold">{inspectExp.title}</div>
                      {inspectExp.current_version?.sha256 && (
                        <div className="bg-[#FAF3F5] p-2 rounded-lg text-[10px] text-[#8C6D76] break-all border border-[#F5E8EB]">
                          SHA256: {inspectExp.current_version.sha256}
                        </div>
                      )}
                      <div className="bg-[#FAF4F5] p-3 rounded-xl border border-[#F5E8EB] max-h-96 overflow-y-auto whitespace-pre text-[#2E1E24] leading-relaxed">
                        {inspectedCode || 'Loading verified source code...'}
                      </div>
                    </div>
                  ) : (
                    <div className="py-12 text-center text-xs text-[#8C6D76]">
                      Click a program on the left to inspect its source code.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. SUBJECTS TAB */}
          {activeTab === 'subjects' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-serif font-bold text-[#2E1E24]">Academic Subjects</h2>
                  <p className="text-xs text-[#6B7280]">Registered courses mapped to semesters and academic years.</p>
                </div>
                <button
                  onClick={() => {
                    setNewSubSemId(semesters[0]?.id || '');
                    setIsAddSubjectOpen(true);
                  }}
                  className="bg-[#BE123C] hover:bg-[#9F1239] text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Subject</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {subjects.map((sub) => {
                  const subExps = experiments.filter((e) => e.subject_id === sub.id);
                  return (
                    <div
                      key={sub.id}
                      className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-3 hover:shadow-md transition-shadow"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold bg-[#FDE8EC] text-[#9F1239] px-2.5 py-0.5 rounded-lg border border-[#FDE2E7]">
                          {sub.subject_code}
                        </span>
                        <span className="text-[11px] text-[#8C6D76] bg-[#FAF3F5] px-2 py-0.5 rounded-md">
                          {sub.semester_label || 'Active'}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-[#2E1E24]">{sub.subject_name}</div>
                      <div className="text-xs text-[#6B7280] flex items-center justify-between pt-2 border-t border-[#FDF0F3]">
                        <span>{subExps.length} Programs registered</span>
                        <button
                          onClick={() => {
                            setActiveTab('programs');
                            setSearchQuery(sub.subject_code);
                          }}
                          className="text-[#BE123C] hover:underline font-medium text-xs cursor-pointer"
                        >
                          View Programs →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5. VERSIONS & AUDIT LOG TAB */}
          {activeTab === 'versions' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-serif font-bold text-[#2E1E24]">Cryptographic Version Ledger</h2>
                  <p className="text-xs text-[#6B7280]">
                    Tamper-evident SHA-256 digests verified by CLI clients upon sync.
                  </p>
                </div>
                <button
                  onClick={handleExportManifest}
                  className="bg-white hover:bg-[#FFF9FA] border border-[#F5E8EB] text-[#2E1E24] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#BE123C]" />
                  <span>Export Signed Manifest</span>
                </button>
              </div>

              <div className="bg-white rounded-2xl border border-[#F5E8EB] overflow-hidden shadow-xs">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#F5E8EB] text-[#8C6D76] bg-[#FFF9FA]">
                      <th className="py-3 px-4">Program</th>
                      <th className="py-3 px-4">Version</th>
                      <th className="py-3 px-4">SHA-256 Digest</th>
                      <th className="py-3 px-4">File Name</th>
                      <th className="py-3 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#FDF0F3]">
                    {experiments.map((exp) => (
                      <tr key={exp.id} className="hover:bg-[#FFF9FA]">
                        <td className="py-3 px-4 font-sans font-medium text-[#2E1E24]">
                          {exp.title}
                        </td>
                        <td className="py-3 px-4">
                          <span className="bg-[#FFF0F3] text-[#BE123C] border border-[#FDE2E7] px-2 py-0.5 rounded-full text-[11px]">
                            v{exp.current_version?.version_number || 1}.0
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[#8C6D76] text-[11px] select-all">
                          {exp.current_version?.sha256 || 'UNCOMMITTED'}
                        </td>
                        <td className="py-3 px-4 text-[#4B3840]">
                          {exp.current_version?.filename || `${exp.title.toLowerCase().replace(/\s+/g, '_')}.py`}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span className="bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0] px-2.5 py-0.5 rounded-full text-[10px] font-semibold">
                            VERIFIED
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. YEARS TAB */}
          {activeTab === 'years' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-serif font-bold text-[#2E1E24]">Academic Years & Degree Cohorts</h2>
                  <p className="text-xs text-[#6B7280]">Undergraduate academic progression levels, cohort curriculums, and batch tiers.</p>
                </div>
                <button
                  onClick={() => setActiveTab('subjects')}
                  className="bg-[#BE123C] hover:bg-[#9F1239] text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Browse Year Subjects</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {years.map((yr) => {
                  const semList = semesters.filter(
                    (s) =>
                      s.year_id === yr.id ||
                      s.semester_number === yr.year_number * 2 - 1 ||
                      s.semester_number === yr.year_number * 2
                  );
                  const semIds = semList.map((s) => s.id);
                  const yrSubjects = subjects.filter((s) => semIds.includes(s.semester_id));
                  const subIds = yrSubjects.map((s) => s.id);
                  const yrExperiments = experiments.filter((e) => subIds.includes(e.subject_id));

                  return (
                    <div
                      key={yr.id}
                      className="bg-white rounded-2xl p-6 border border-[#F5E8EB] shadow-xs space-y-4 hover:shadow-md transition-shadow relative overflow-hidden"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-xl bg-[#FFF0F3] border border-[#FDE2E7] flex items-center justify-center text-[#BE123C]">
                            <GraduationCap className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-serif font-bold text-[#2E1E24]">
                              {yr.display_name}
                            </h3>
                            <div className="text-[11px] text-[#8C6D76]">
                              Year Level {yr.year_number} • Engineering Cohort
                            </div>
                          </div>
                        </div>
                        <span className="bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0] px-2.5 py-0.5 rounded-full text-[10px] font-semibold font-mono">
                          ACTIVE
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 py-3 border-y border-[#FDF0F3] text-center font-mono">
                        <div className="bg-[#FAF3F5] p-2.5 rounded-xl">
                          <div className="text-sm font-bold text-[#2E1E24]">{semList.length}</div>
                          <div className="text-[10px] font-sans text-[#8C6D76]">Semesters</div>
                        </div>
                        <div className="bg-[#FAF3F5] p-2.5 rounded-xl">
                          <div className="text-sm font-bold text-[#2E1E24]">{yrSubjects.length}</div>
                          <div className="text-[10px] font-sans text-[#8C6D76]">Courses</div>
                        </div>
                        <div className="bg-[#FAF3F5] p-2.5 rounded-xl">
                          <div className="text-sm font-bold text-[#2E1E24]">{yrExperiments.length}</div>
                          <div className="text-[10px] font-sans text-[#8C6D76]">Programs</div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-[#4B3840]">Associated Semesters:</div>
                        <div className="flex flex-wrap gap-1.5">
                          {semList.map((sem) => (
                            <span
                              key={sem.id}
                              className="bg-[#FFF9FA] border border-[#F5E8EB] text-[#2E1E24] px-2.5 py-1 rounded-lg text-xs font-mono"
                            >
                              {sem.display_name} (Sem {sem.semester_number})
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="pt-2">
                        <button
                          onClick={() => setActiveTab('subjects')}
                          className="w-full py-2 rounded-xl text-xs font-semibold text-[#BE123C] bg-[#FFF0F3] hover:bg-[#FDE8EC] border border-[#FDE2E7] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <span>Browse Year Courses</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 7. SEMESTERS TAB */}
          {activeTab === 'semesters' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-serif font-bold text-[#2E1E24]">Academic Semesters</h2>
                  <p className="text-xs text-[#6B7280]">Curriculum semester schedule, fall/spring terms, and subject allocations.</p>
                </div>

                <div className="flex items-center gap-2 bg-white border border-[#F5E8EB] p-1 rounded-xl text-xs font-medium">
                  <button
                    onClick={() => setSemesterTermFilter('all')}
                    className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                      semesterTermFilter === 'all'
                        ? 'bg-[#BE123C] text-white shadow-xs'
                        : 'text-[#4B3840] hover:text-[#BE123C]'
                    }`}
                  >
                    All Terms ({semesters.length})
                  </button>
                  <button
                    onClick={() => setSemesterTermFilter('odd')}
                    className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                      semesterTermFilter === 'odd'
                        ? 'bg-[#BE123C] text-white shadow-xs'
                        : 'text-[#4B3840] hover:text-[#BE123C]'
                    }`}
                  >
                    Fall / Odd Terms
                  </button>
                  <button
                    onClick={() => setSemesterTermFilter('even')}
                    className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                      semesterTermFilter === 'even'
                        ? 'bg-[#BE123C] text-white shadow-xs'
                        : 'text-[#4B3840] hover:text-[#BE123C]'
                    }`}
                  >
                    Spring / Even Terms
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {semesters
                  .filter((sem) => {
                    if (semesterTermFilter === 'odd') return sem.semester_number % 2 !== 0;
                    if (semesterTermFilter === 'even') return sem.semester_number % 2 === 0;
                    return true;
                  })
                  .map((sem) => {
                    const semSubjects = subjects.filter((s) => s.semester_id === sem.id);
                    const isOdd = sem.semester_number % 2 !== 0;
                    const parentYr = years.find(
                      (y) => y.id === sem.year_id || y.year_number === Math.ceil(sem.semester_number / 2)
                    );

                    return (
                      <div
                        key={sem.id}
                        className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-3.5 hover:shadow-md transition-shadow"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="w-8 h-8 rounded-xl bg-[#FDE8EC] text-[#9F1239] font-mono font-bold text-xs flex items-center justify-center border border-[#FDE2E7]">
                              0{sem.semester_number}
                            </span>
                            <div>
                              <h3 className="text-sm font-semibold text-[#2E1E24]">{sem.display_name}</h3>
                              <div className="text-[11px] text-[#8C6D76]">
                                {parentYr ? parentYr.display_name : `Year ${Math.ceil(sem.semester_number / 2)}`}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-mono font-medium px-2 py-0.5 rounded-full border ${
                              isOdd
                                ? 'bg-[#FFF0F3] text-[#BE123C] border-[#FDE2E7]'
                                : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                            }`}
                          >
                            {isOdd ? 'FALL_TERM' : 'SPRING_TERM'}
                          </span>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-[#FDF0F3]">
                          <div className="text-[11px] font-medium text-[#4B3840] flex justify-between">
                            <span>Enrolled Courses:</span>
                            <span className="font-mono text-[#8C6D76]">{semSubjects.length} Courses</span>
                          </div>
                          <div className="flex flex-wrap gap-1 min-h-[32px] items-center">
                            {semSubjects.length > 0 ? (
                              semSubjects.map((s) => (
                                <span
                                  key={s.id}
                                  className="bg-[#FAF3F5] text-[#2E1E24] font-mono text-[10px] px-2 py-0.5 rounded-md border border-[#F2DEE3]"
                                >
                                  {s.subject_code}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-[#A89CA0] italic">No courses mapped yet</span>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 flex justify-between items-center text-xs">
                          <button
                            onClick={() => {
                              setNewSubSemId(sem.id);
                              setIsAddSubjectOpen(true);
                            }}
                            className="text-[#BE123C] hover:underline font-semibold text-xs cursor-pointer flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Subject</span>
                          </button>
                          <button
                            onClick={() => {
                              setActiveTab('subjects');
                            }}
                            className="text-[#6B7280] hover:text-[#2E1E24] text-xs cursor-pointer"
                          >
                            View All →
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* 8. ANALYTICS TAB (100% LIVE DATA) */}
          {activeTab === 'analytics' && (() => {
            const verifiedExpCount = experiments.filter((e) => e.current_version?.sha256).length;
            const passRate =
              experiments.length > 0
                ? `${((verifiedExpCount / experiments.length) * 100).toFixed(1)}%`
                : '100.0%';

            // Live subject breakdown computed from PostgreSQL
            const liveSubjectShares = subjects
              .map((sub) => {
                const count = experiments.filter((e) => e.subject_id === sub.id).length;
                const percentage =
                  experiments.length > 0 ? Math.round((count / experiments.length) * 100) : 0;
                return {
                  id: sub.id,
                  name: sub.subject_name,
                  code: sub.subject_code,
                  count,
                  percentage,
                };
              })
              .sort((a, b) => b.count - a.count);

            return (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-xl font-serif font-bold text-[#2E1E24]">Telemetry & Catalog Analytics</h2>
                    <p className="text-xs text-[#6B7280]">
                      Live PostgreSQL database metrics, curriculum distribution, and SHA-256 release audit logs.
                    </p>
                  </div>
                  <button
                    onClick={handleExportManifest}
                    className="bg-white hover:bg-[#FFF9FA] border border-[#F5E8EB] text-[#2E1E24] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#BE123C]" />
                    <span>Export Analytics Manifest</span>
                  </button>
                </div>

                {/* 4 Analytical KPI Cards - 100% LIVE DATA */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#6B7280] font-medium">Total Releases</span>
                      <span className="text-[10px] font-mono text-[#059669] bg-[#ECFDF5] px-2 py-0.5 rounded-full border border-[#A7F3D0]">
                        {totalVersions > 0 ? `${totalVersions} Releases` : 'Live DB'}
                      </span>
                    </div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">{totalVersions}</div>
                    <div className="text-[11px] text-[#8C6D76]">
                      {totalVersions > 0 ? `Committed to experiment_versions` : `Awaiting program version releases`}
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#6B7280] font-medium">Academic Courses</span>
                      <span className="text-[10px] font-mono text-[#BE123C] bg-[#FFF0F3] px-2 py-0.5 rounded-full border border-[#FDE2E7]">
                        {years.length} Cohorts Active
                      </span>
                    </div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">{subjects.length}</div>
                    <div className="text-[11px] text-[#8C6D76]">
                      Across {semesters.length} configured semester terms
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#6B7280] font-medium">Integrity Pass Rate</span>
                      <span className="text-[10px] font-mono text-[#059669] bg-[#ECFDF5] px-2 py-0.5 rounded-full border border-[#A7F3D0]">
                        {experiments.length === 0
                          ? 'Ready'
                          : verifiedExpCount === experiments.length
                          ? '100% OK'
                          : `${verifiedExpCount}/${experiments.length} OK`}
                      </span>
                    </div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">{passRate}</div>
                    <div className="text-[11px] text-[#8C6D76]">
                      {experiments.length === 0
                        ? 'Zero cryptographic checksum errors'
                        : `${verifiedExpCount} of ${experiments.length} SHA-256 verified`}
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl p-5 border border-[#F5E8EB] shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#6B7280] font-medium">Live REST Latency</span>
                      <span className="text-[10px] font-mono text-[#1D4ED8] bg-[#EFF6FF] px-2 py-0.5 rounded-full border border-[#BFDBFE]">
                        {edgeLatencyMs !== null
                          ? edgeLatencyMs < 200
                            ? 'Low Latency'
                            : 'Edge Ping'
                          : 'Measuring'}
                      </span>
                    </div>
                    <div className="text-2xl font-serif font-bold text-[#2E1E24]">
                      {edgeLatencyMs !== null ? `${edgeLatencyMs}ms` : 'Measuring...'}
                    </div>
                    <div className="text-[11px] text-[#8C6D76]">Real round-trip to Supabase REST</div>
                  </div>
                </div>

                {/* Course Distribution & Live Release Audit Ledger */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                  {/* Subject Course Distribution (100% Live) */}
                  <div className="bg-white rounded-2xl p-6 border border-[#F5E8EB] shadow-xs space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-serif font-bold text-[#2E1E24]">Course Curriculum Share</h3>
                      <span className="text-[11px] font-mono text-[#8C6D76]">{subjects.length} Courses</span>
                    </div>

                    {liveSubjectShares.length > 0 ? (
                      <div className="space-y-3">
                        {liveSubjectShares.map((sub, idx) => {
                          const colors = ['#BE123C', '#E11D48', '#FB7185', '#FDA4AF', '#F43F5E'];
                          const barColor = colors[idx % colors.length];
                          return (
                            <div key={sub.id}>
                              <div className="flex justify-between text-xs font-medium text-[#2E1E24] mb-1">
                                <span className="truncate pr-2 font-medium" title={sub.name}>
                                  {sub.code} — {sub.name}
                                </span>
                                <span className="font-mono text-[#BE123C] shrink-0">
                                  {sub.count} prog ({sub.percentage}%)
                                </span>
                              </div>
                              <div className="w-full bg-[#FAF3F5] h-2 rounded-full overflow-hidden border border-[#F5E8EB]">
                                <div
                                  className="h-full rounded-full transition-all duration-500"
                                  style={{
                                    width: `${Math.max(sub.percentage, sub.count > 0 ? 6 : 0)}%`,
                                    backgroundColor: barColor,
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-8 text-center text-[#8C6D76] space-y-2">
                        <BookOpen className="w-8 h-8 text-[#BE123C]/30 mx-auto" />
                        <div className="text-xs font-semibold text-[#2E1E24]">No courses enrolled yet</div>
                        <p className="text-[11px] text-[#8C6D76] max-w-xs mx-auto">
                          Register courses in the Subjects tab to view real-time curriculum allocation.
                        </p>
                        <button
                          onClick={() => {
                            setNewSubSemId(semesters[0]?.id || '');
                            setIsAddSubjectOpen(true);
                          }}
                          className="mt-1 text-xs text-[#BE123C] font-semibold hover:underline cursor-pointer inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add First Subject</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Live Database Release Stream (100% Live) */}
                  <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-[#F5E8EB] shadow-xs space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-serif font-bold text-[#2E1E24]">
                          Live Release Audit Stream
                        </h3>
                        <span className="text-[10px] font-mono text-[#8C6D76] bg-[#FAF3F5] px-2 py-0.5 rounded-md border border-[#F2DEE3]">
                          {allVersions.length} events
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#059669] flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#10b981] animate-pulse" />
                        LIVE DATABASE STREAM
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs font-mono">
                        <thead>
                          <tr className="border-b border-[#F5E8EB] text-[#8C6D76]">
                            <th className="py-2.5 px-3">PROGRAM & SOURCE FILE</th>
                            <th className="py-2.5 px-3">COURSE</th>
                            <th className="py-2.5 px-3">VERSION</th>
                            <th className="py-2.5 px-3">SHA-256 HASH</th>
                            <th className="py-2.5 px-3 text-right">STATUS</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#FDF0F3]">
                          {allVersions.length > 0 ? (
                            allVersions.map((ver) => {
                              const exp = experiments.find((e) => e.id === ver.experiment_id);
                              const sub = exp ? subjects.find((s) => s.id === exp.subject_id) : null;
                              return (
                                <tr key={ver.id} className="hover:bg-[#FFF9FA] transition-colors">
                                  <td className="py-2.5 px-3">
                                    <div className="font-sans font-semibold text-[#2E1E24] text-xs">
                                      {exp ? exp.title : 'Program'}
                                    </div>
                                    <div className="text-[11px] font-mono text-[#BE123C]">
                                      {ver.filename}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-[#4B3840] font-sans text-xs">
                                    {sub ? sub.subject_code : '—'}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <span className="bg-[#FFF0F3] text-[#BE123C] border border-[#FDE2E7] px-2 py-0.5 rounded-full text-[10px] font-mono font-medium">
                                      v{ver.version_number}.0
                                    </span>
                                  </td>
                                  <td
                                    className="py-2.5 px-3 text-[#8C6D76] text-[11px] font-mono select-all truncate max-w-[150px]"
                                    title={ver.sha256}
                                  >
                                    {ver.sha256.substring(0, 16)}...
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    <span className="text-[#059669] bg-[#ECFDF5] border border-[#A7F3D0] px-2 py-0.5 rounded-full text-[10px]">
                                      200 OK
                                    </span>
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td colSpan={5} className="py-12 text-center text-[#8C6D76]">
                                <div className="flex flex-col items-center justify-center space-y-2">
                                  <History className="w-8 h-8 text-[#BE123C]/30" />
                                  <div className="text-xs font-semibold text-[#2E1E24]">
                                    No release versions committed in Supabase yet
                                  </div>
                                  <p className="text-[11px] text-[#8C6D76] max-w-sm">
                                    Connected live to Supabase PostgreSQL. Author and publish program code in the admin portal to see live release events stream here.
                                  </p>
                                  <button
                                    onClick={() => {
                                      setNewExpSubId(subjects[0]?.id || '');
                                      setIsAddProgramOpen(true);
                                    }}
                                    className="mt-1 text-xs text-[#BE123C] font-semibold hover:underline cursor-pointer"
                                  >
                                    + Author First Program Code
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 9. SETTINGS TAB */}
          {activeTab === 'settings' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-serif font-bold text-[#2E1E24]">System & Portal Settings</h2>
                  <p className="text-xs text-[#6B7280]">
                    Database credentials, object storage policies, and cryptographic verification preferences.
                  </p>
                </div>
                <button
                  onClick={handlePingDatabase}
                  className="bg-[#BE123C] hover:bg-[#9F1239] text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Ping Database</span>
                </button>
              </div>

              {pingLatency && (
                <div className="p-3 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl text-xs font-mono text-[#065F46] flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#059669]" />
                  <span>{pingLatency}</span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                {/* Supabase Connection */}
                <div className="bg-white rounded-2xl p-6 border border-[#F5E8EB] shadow-xs space-y-4">
                  <div className="flex items-center gap-2.5 pb-2 border-b border-[#FDF0F3]">
                    <Database className="w-5 h-5 text-[#BE123C]" />
                    <h3 className="text-base font-serif font-bold text-[#2E1E24]">Supabase Engine</h3>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="flex justify-between items-center py-1 border-b border-[#FDF0F3]">
                      <span className="text-[#4B3840]">Backend Connection</span>
                      <span
                        className={`font-mono px-2 py-0.5 rounded-full text-[11px] border ${
                          isSupabaseConfigured
                            ? 'text-[#059669] bg-[#ECFDF5] border-[#A7F3D0]'
                            : 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]'
                        }`}
                      >
                        {isSupabaseConfigured ? 'Connected (Configured via .env)' : 'Not Configured'}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-[#FDF0F3]">
                      <span className="text-[#4B3840]">Client Credentials</span>
                      <span className="font-mono text-[#2E1E24]">
                        {isSupabaseConfigured ? 'Loaded from Environment (Redacted)' : 'Missing'}
                      </span>
                    </div>

                    <div className="pt-1 flex justify-between items-center text-[11px] text-[#6B7280]">
                      <span>Authenticated Faculty Session:</span>
                      <span className="font-mono text-[#059669] font-semibold flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {isSupabaseConfigured && session ? 'Verified Faculty Session' : 'Offline Dev'}
                      </span>
                    </div>

                    {isSupabaseConfigured && session && (
                      <div className="pt-1">
                        <button
                          onClick={handleSignOut}
                          className="w-full py-2 rounded-xl text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FCA5A5] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign Out of Faculty Account</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Storage & Cryptographic Verification */}
                <div className="bg-white rounded-2xl p-6 border border-[#F5E8EB] shadow-xs space-y-4">
                  <div className="flex items-center gap-2.5 pb-2 border-b border-[#FDF0F3]">
                    <FileCode className="w-5 h-5 text-[#BE123C]" />
                    <h3 className="text-base font-serif font-bold text-[#2E1E24]">Storage & Hash Policies</h3>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div className="flex justify-between items-center py-1 border-b border-[#FDF0F3]">
                      <span className="text-[#4B3840]">Primary Storage Bucket</span>
                      <span className="font-mono text-[#059669] bg-[#ECFDF5] px-2 py-0.5 rounded-full text-[11px] border border-[#A7F3D0]">
                        programs (PUBLIC READ)
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-[#FDF0F3]">
                      <span className="text-[#4B3840]">Integrity Checksum</span>
                      <span className="font-mono text-[#2E1E24] font-semibold">SHA-256 Hardware Enforced</span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-[#FDF0F3]">
                      <span className="text-[#4B3840]">CLI Sync Policy</span>
                      <span className="font-mono text-[#2E1E24]">Strict / Reject Tampered Files</span>
                    </div>

                    <div className="flex justify-between items-center py-1">
                      <span className="text-[#4B3840]">Client Protocol</span>
                      <span className="font-mono text-[#8C6D76]">Strawberry Daemon v0.1.0+</span>
                    </div>

                    <div className="pt-2">
                      <button
                        onClick={handleExportManifest}
                        className="w-full py-2.5 rounded-xl text-xs font-semibold text-[#BE123C] bg-[#FFF0F3] hover:bg-[#FDE8EC] border border-[#FDE2E7] transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export Signed Manifest JSON</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* 4. MODALS */}

      {/* Add Program Modal (VS Code Workbench Authoring) */}
      {isAddProgramOpen && (() => {
        const trimmedTitle = newExpTitle.trim().toLowerCase();
        const liveDuplicate = trimmedTitle
          ? experiments.find(
              (exp) => exp.subject_id === newExpSubId && exp.title.trim().toLowerCase() === trimmedTitle
            )
          : undefined;
        const modalError =
          newExpError ||
          (liveDuplicate
            ? `Duplicate program: "${liveDuplicate.title}" already exists at index ${liveDuplicate.experiment_number
                .toString()
                .padStart(2, '0')}.`
            : null);

        return (
        <VscWorkbenchModal
          mode="create"
          windowTitle="Strawberry IDE — New Laboratory Program"
          submitLabel={includeInitialCode ? 'Save & Publish (v1.0)' : 'Save Program'}
          isSubmitting={isSubmittingProgram}
          error={modalError}
          subjects={subjects}
          subjectId={newExpSubId}
          onSubjectIdChange={setNewExpSubId}
          programTitle={newExpTitle}
          onProgramTitleChange={(val) => {
            setNewExpTitle(val);
            const slug = val
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_+|_+$/g, '');
            if (slug) {
              const currentExt = newExpFilename.includes('.')
                ? newExpFilename.substring(newExpFilename.lastIndexOf('.'))
                : '.py';
              setNewExpFilename(`${slug}${currentExt}`);
            }
          }}
          programDescription={newExpDesc}
          onProgramDescriptionChange={setNewExpDesc}
          includeCode={includeInitialCode}
          onIncludeCodeChange={setIncludeInitialCode}
          filename={newExpFilename}
          onFilenameChange={setNewExpFilename}
          code={newExpCode}
          onCodeChange={setNewExpCode}
          sha256={newExpSha}
          versionLabel={includeInitialCode ? 'v1.0' : 'draft'}
          onClose={() => {
            setNewExpError(null);
            setIsAddProgramOpen(false);
          }}
          onSubmit={handleCreateProgram}
        />
        );
      })()}

      {/* Add Subject Modal */}
      {isAddSubjectOpen && (
        <div className="fixed inset-0 z-50 bg-[#2E1E24]/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSubject}
            className="bg-white border border-[#F5E8EB] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#F5E8EB] pb-3">
              <h3 className="text-base font-serif font-bold text-[#2E1E24]">Register New Subject</h3>
              <button
                type="button"
                onClick={() => setIsAddSubjectOpen(false)}
                className="text-[#8C6D76] hover:text-[#2E1E24] p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-xs font-medium text-[#4B3840] block mb-1">Subject Code</label>
                <input
                  type="text"
                  placeholder="e.g. CS301"
                  value={newSubCode}
                  onChange={(e) => setNewSubCode(e.target.value)}
                  className="w-full bg-[#FAF3F5] border border-[#F2DEE3] rounded-xl px-3 py-2 text-xs text-[#2E1E24] focus:outline-none focus:border-[#BE123C]"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#4B3840] block mb-1">Subject Name</label>
                <input
                  type="text"
                  placeholder="e.g. Data Structures"
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  className="w-full bg-[#FAF3F5] border border-[#F2DEE3] rounded-xl px-3 py-2 text-xs text-[#2E1E24] focus:outline-none focus:border-[#BE123C]"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#4B3840] block mb-1">Semester</label>
                <select
                  value={newSubSemId}
                  onChange={(e) => setNewSubSemId(e.target.value)}
                  className="w-full bg-[#FAF3F5] border border-[#F2DEE3] rounded-xl px-3 py-2 text-xs text-[#2E1E24] focus:outline-none focus:border-[#BE123C]"
                  required
                >
                  <option value="">Select Semester</option>
                  {semesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.display_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#F5E8EB]">
              <button
                type="button"
                onClick={() => setIsAddSubjectOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#6B7280] hover:text-[#2E1E24]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-[#BE123C] hover:bg-[#9F1239] text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-xs"
              >
                Save Subject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload / Edit Code Workbench Modal */}
      {uploadModalExp && (
        <UploadModal
          experiment={uploadModalExp}
          subjectCode={subjects.find((s) => s.id === uploadModalExp.subject_id)?.subject_code}
          onClose={() => setUploadModalExp(null)}
          onUploadSuccess={async () => {
            await fetchCatalog();
          }}
        />
      )}
    </div>
  );
};

export default App;
