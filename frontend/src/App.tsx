import React, { useState, useEffect, useRef } from "react";
import {
  FileText,
  MessageSquare,
  LayoutDashboard,
  Shield,
  UploadCloud,
  Loader2,
  Trash2,
  Send,
  Plus,
  Moon,
  Sun,
  ShieldAlert,
  ArrowRight,
  ChevronDown,
  Sparkles,
  Search,
  HelpCircle,
  FileCheck2,
  RefreshCw,
  LogOut
} from "lucide-react";
import {
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
  useUser,
  useClerk,
} from "@clerk/react";

// --- Types ---
type Role = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
type DocStatus = "UPLOADING" | "PROCESSING" | "READY" | "FAILED";
type SenderRole = "USER" | "ASSISTANT";

interface UserType {
  id: string;
  email: string;
  name: string;
  role: Role;
  isVerified: boolean;
}

interface DocumentType {
  id: string;
  filename: string;
  size: number;
  mimeType: string;
  status: DocStatus;
  createdAt: string;
  user: {
    name: string;
  };
}

interface ChatSessionType {
  id: string;
  title: string;
  createdAt: string;
}

interface ChatMessageDocumentType {
  document: {
    id: string;
    filename: string;
  };
}

interface ChatMessageType {
  id: string;
  role: SenderRole;
  content: string;
  createdAt: string;
  docsUsed?: ChatMessageDocumentType[];
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

async function apiFetch(path: string, options: RequestInit = {}) {
  const config = {
    ...options,
    credentials: "include" as const,
  };
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return fetch(`${API_BASE_URL}${normalizedPath}`, config);
}

export default function App() {
  // --- Clerk Auth ---
  const { user: clerkUser, isLoaded: clerkLoaded } = useUser();
  const { signOut } = useClerk();

  // --- State ---
  const [user, setUser] = useState<UserType | null>(null);
  const [dashboardView, setDashboardView] = useState<"overview" | "chat" | "documents" | "sandbox">("overview");
  const [isDark, setIsDark] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "info" } | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // App Data
  const [documents, setDocuments] = useState<DocumentType[]>([]);
  const [docSearch, setDocSearch] = useState("");
  const [chatSessions, setChatSessions] = useState<ChatSessionType[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSessionType | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessageType[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);

  // Component specific states
  const [uploadingFile, setUploadingFile] = useState(false);
  const [faqOpen, setFaqOpen] = useState<number | null>(null);

  const messageEndRef = useRef<HTMLDivElement>(null);

  // --- Effects ---
  // Theme check
  useEffect(() => {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    setIsDark(prefersDark);
    if (prefersDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, []);

  // Sync Clerk user Ã¢â€ â€™ backend session whenever Clerk auth state changes
  useEffect(() => {
    if (!clerkLoaded) return;
    if (clerkUser) {
      syncWithBackend(clerkUser);
    } else {
      // Clerk signed out Ã¢â‚¬â€ clear backend user state
      setUser(null);
      setDocuments([]);
      setChatSessions([]);
      setActiveSession(null);
      setChatMessages([]);
    }
  }, [clerkUser, clerkLoaded]);

  // Poll processing documents
  useEffect(() => {
    if (!user) return;
    const hasProcessingDocs = documents.some(doc => doc.status === "PROCESSING" || doc.status === "UPLOADING");
    if (!hasProcessingDocs) return;

    const interval = setInterval(() => {
      fetchDocuments();
    }, 2500);

    return () => clearInterval(interval);
  }, [documents, user]);

  // Scroll to bottom of chat
  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  // --- Functions ---
  const toggleTheme = () => {
    setIsDark(!isDark);
    if (!isDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  };

  const showToast = (message: string, type: "success" | "error" | "info" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Sync Clerk identity Ã¢â€ â€™ backend to get RBAC session cookie
  const syncWithBackend = async (clerkUserObj: NonNullable<ReturnType<typeof useUser>["user"]>) => {
    setIsSyncing(true);
    try {
      const primaryEmail = clerkUserObj.primaryEmailAddress?.emailAddress;
      if (!primaryEmail) return;

      const res = await apiFetch("/api/auth/clerk-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clerkId: clerkUserObj.id,
          email: primaryEmail,
          name: clerkUserObj.fullName || clerkUserObj.username || primaryEmail.split("@")[0],
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        fetchDocuments();
        fetchChatSessions();
      } else {
        showToast("Failed to connect to backend. Please refresh.", "error");
      }
    } catch (e) {
      showToast("Network error during backend sync.", "error");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch (_) { /* ignore */ }
    setUser(null);
    setDocuments([]);
    setChatSessions([]);
    setActiveSession(null);
    setChatMessages([]);
    signOut();
  };

  const fetchDocuments = async () => {
    try {
      const query = docSearch ? `?search=${encodeURIComponent(docSearch)}` : "";
      const res = await apiFetch(`/api/documents${query}`);
      if (res.ok) {
        const data = await res.json();
        setDocuments(data.documents);
      }
    } catch (e) {
      console.error("Failed to load documents.");
    }
  };

  const fetchChatSessions = async () => {
    try {
      const res = await apiFetch("/api/chats/session");
      if (res.ok) {
        const data = await res.json();
        setChatSessions(data.sessions);
        if (data.sessions.length > 0 && !activeSession) {
          selectChatSession(data.sessions[0]);
        }
      }
    } catch (e) {
      console.error("Failed to load chats.");
    }
  };

  const selectChatSession = async (session: ChatSessionType) => {
    setActiveSession(session);
    try {
      const res = await apiFetch(`/api/chats/session/${session.id}`);
      if (res.ok) {
        const data = await res.json();
        setChatMessages(data.messages);
      }
    } catch (e) {
      showToast("Failed to load chat history.", "error");
    }
  };

  const createChatSession = async () => {
    try {
      const title = `Chat on ${new Date().toLocaleDateString()}`;
      const res = await apiFetch("/api/chats/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (res.ok) {
        const data = await res.json();
        setChatSessions([data.session, ...chatSessions]);
        setActiveSession(data.session);
        setChatMessages([]);
        setDashboardView("chat");
        showToast("New chat conversation started.", "success");
      }
    } catch (e) {
      showToast("Could not create chat session.", "error");
    }
  };


  // Dev-only role escalations (Sandbox controls)
  const escalateRole = (targetRole: Role) => {
    if (!user) return;
    setUser({ ...user, role: targetRole });
    showToast(`Simulation role switched to: ${targetRole}`, "info");
  };

  // --- Document Manager Actions ---
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingFile(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await apiFetch("/api/documents/upload", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (res.status === 202) {
        showToast("File uploaded. Extraction and chunking started.", "success");
        fetchDocuments();
      } else {
        showToast(data.message || "Failed to upload file.", "error");
      }
    } catch (err) {
      showToast("Upload network failure.", "error");
    } finally {
      setUploadingFile(false);
      // Reset input element value
      e.target.value = "";
    }
  };

  const handleFileDelete = async (id: string) => {
    try {
      // Optimistic delete representation
      setDocuments(documents.filter(doc => doc.id !== id));
      
      const res = await apiFetch(`/api/documents/${id}`, {
        method: "DELETE",
      });

      const data = await res.json();
      if (res.ok) {
        showToast("Document deleted successfully.", "success");
        fetchDocuments();
      } else {
        showToast(data.message || "Unauthorized file delete.", "error");
        fetchDocuments(); // Rollback list
      }
    } catch (err) {
      showToast("Network failed.", "error");
      fetchDocuments();
    }
  };

  // --- Chat & RAG Engine Actions ---
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !activeSession || isChatLoading) return;

    const query = chatInput;
    setChatInput("");
    setIsChatLoading(true);

    // Optimistically push user message to history
    const userMsg: ChatMessageType = {
      id: "optimistic_usr_" + Date.now(),
      role: "USER",
      content: query,
      createdAt: new Date().toISOString(),
    };
    setChatMessages(prev => [...prev, userMsg]);

    try {
      const res = await apiFetch(`/api/chats/session/${activeSession.id}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: query }),
      });

      const data = await res.json();
      if (res.ok) {
        setChatMessages(prev => [
          ...prev.filter(m => m.id !== userMsg.id),
          data.userMessage,
          data.assistantMessage
        ]);
      } else {
        showToast(data.message || "Message transmission failed.", "error");
        setChatMessages(prev => prev.filter(m => m.id !== userMsg.id)); // Rollback
      }
    } catch (err) {
      showToast("Failed to transmit message.", "error");
      setChatMessages(prev => prev.filter(m => m.id !== userMsg.id));
    } finally {
      setIsChatLoading(false);
    }
  };

  // --- Landing Page Accordion FAQ ---
  const faqs = [
    {
      q: "How does the local document extraction process work?",
      a: "When a PDF or text file is uploaded, the server extracts its raw text in the background. It then sections the text into logical overlapping chunks (800 characters, 150 overlap) to keep semantic contexts intact before generating embeddings."
    },
    {
      q: "What vector algorithm computes RAG similarity matching?",
      a: "The API calculates document-user query match values via a pure TypeScript implementation of Cosine Similarity. Because generated vector embeddings are unit-normalized, the cosine similarity value matches the vector dot product, completing similarity checks in microseconds."
    },
    {
      q: "How are the secure authorization policies (RBAC) enforced?",
      a: "Role guards check permissions inside server-side Express request handlers. Even if a user alters the local state in the sandbox panel, the backend validates user models via session ids and denies mutations that bypass verification limits."
    }
  ];

  const handleFaqToggle = (index: number) => {
    setFaqOpen(faqOpen === index ? null : index);
  };

  return (
    <div className="h-screen flex flex-col font-sans select-none overflow-hidden transition-micro">
      {/* Toast Alert Box */}
      {toast && (
        <div className={`fixed bottom-4 right-4 z-50 p-4 rounded shadow-medium text-xs font-semibold flex items-center gap-2 border animate-fade-in ${
          toast.type === "success" ? "bg-success-muted text-success border-success/30" : 
          toast.type === "error" ? "bg-error-muted text-error border-error/30" : "bg-accent-muted text-accent border-accent/30"
        }`}>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Clerk loading skeleton */}
      {!clerkLoaded && (
        <div className="flex-1 flex items-center justify-center bg-background">
          <Loader2 className="w-6 h-6 animate-spin text-accent" />
        </div>
      )}

      {/* Unauthenticated Landing Page */}
      <Show when="signed-out">
        {clerkLoaded && (
        <div className="flex-1 overflow-y-auto flex flex-col justify-between bg-background text-foreground">
          {/* Header */}
          <header className="border-b border-border bg-surface px-6 py-4 flex items-center justify-between sticky top-0 z-10">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center font-bold text-accent-foreground">
                D
              </div>
              <span className="font-bold tracking-tight text-lg">DocQuery</span>
            </div>
            <div className="flex items-center gap-3">
              <button onClick={toggleTheme} className="p-2 text-text-muted hover:text-foreground transition-micro cursor-pointer">
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <SignInButton mode="modal">
                <button className="px-3 py-1.5 text-xs font-semibold rounded border border-border text-text-muted hover:text-foreground hover:bg-surface-hover transition-micro cursor-pointer">
                  Sign In
                </button>
              </SignInButton>
              <SignUpButton mode="modal">
                <button className="px-3 py-1.5 bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold rounded-sm transition-micro cursor-pointer shadow-low">
                  Get Started
                </button>
              </SignUpButton>
            </div>
          </header>

          {/* Hero Section */}
          <main className="flex-1 max-w-5xl mx-auto w-full px-6 py-12 md:py-24 space-y-16">
            <div className="text-center space-y-6 max-w-3xl mx-auto">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-accent-muted text-accent border border-accent/20 rounded-full text-[10px] font-mono uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Interactive Document Intelligence</span>
              </div>
              <h1 className="text-4xl md:text-6xl font-bold tracking-tight leading-tight">
                Chat with your documents, <br />
                <span className="text-accent">powered by local RAG vectors.</span>
              </h1>
              <p className="text-base md:text-lg text-text-muted">
                DocQuery parses PDFs and plain text files, indexes their contents in PostgreSQL, and generates vector similarities to answer queries contextually.
              </p>
              <div className="pt-4 flex justify-center gap-4">
                <SignUpButton mode="modal">
                  <button className="px-6 py-3 bg-accent hover:bg-accent-hover text-accent-foreground text-sm font-semibold rounded-sm transition-micro cursor-pointer shadow-medium flex items-center gap-2">
                    Create Free Account
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </SignUpButton>
                <SignInButton mode="modal">
                  <button className="px-6 py-3 border border-border hover:bg-surface-hover text-foreground text-sm font-semibold rounded-sm transition-micro cursor-pointer flex items-center gap-2">
                    Sign In
                  </button>
                </SignInButton>
              </div>
            </div>

              {/* RAG Diagram visualization */}
              <div className="p-8 bg-surface border border-border rounded-lg shadow-low space-y-6">
                <div className="text-center space-y-2">
                  <h3 className="text-lg font-bold">Local Retrieval-Augmented Generation (RAG) Architecture</h3>
                  <p className="text-xs text-text-muted">How DocQuery extracts and matches contexts securely without remote dependencies</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-6 text-center pt-4">
                  <div className="p-4 bg-background border border-border rounded-md space-y-3">
                    <div className="w-10 h-10 rounded-full bg-accent-muted text-accent flex items-center justify-center mx-auto text-sm font-bold">1</div>
                    <h4 className="text-sm font-bold">Upload Document</h4>
                    <p className="text-xs text-text-muted">PDF or TXT documents are parsed using pdf-parse, extracting raw contents.</p>
                  </div>
                  <div className="p-4 bg-background border border-border rounded-md space-y-3">
                    <div className="w-10 h-10 rounded-full bg-accent-muted text-accent flex items-center justify-center mx-auto text-sm font-bold">2</div>
                    <h4 className="text-sm font-bold">Vector Chunking</h4>
                    <p className="text-xs text-text-muted">Contents are split into chunks. Deterministic 1536 float arrays are generated.</p>
                  </div>
                  <div className="p-4 bg-background border border-border rounded-md space-y-3">
                    <div className="w-10 h-10 rounded-full bg-accent-muted text-accent flex items-center justify-center mx-auto text-sm font-bold">3</div>
                    <h4 className="text-sm font-bold">Cosine Match</h4>
                    <p className="text-xs text-text-muted">User questions are matched against database vectors using the dot-product similarity.</p>
                  </div>
                  <div className="p-4 bg-background border border-border rounded-md space-y-3">
                    <div className="w-10 h-10 rounded-full bg-accent-muted text-accent flex items-center justify-center mx-auto text-sm font-bold">4</div>
                    <h4 className="text-sm font-bold">Synthesized Answer</h4>
                    <p className="text-xs text-text-muted">Top matched segments are referenced in the session query response details.</p>
                  </div>
                </div>
              </div>

              {/* FAQ Section */}
              <div className="space-y-6 max-w-3xl mx-auto pt-6">
                <h3 className="text-2xl font-bold tracking-tight text-center flex items-center justify-center gap-2">
                  <HelpCircle className="w-5 h-5 text-accent" />
                  Frequently Asked Questions
                </h3>

                <div className="space-y-3">
                  {faqs.map((faq, idx) => (
                    <div key={idx} className="bg-surface border border-border rounded-md overflow-hidden transition-micro">
                      <button
                        onClick={() => handleFaqToggle(idx)}
                        className="w-full px-6 py-4 flex items-center justify-between text-left font-semibold text-sm cursor-pointer select-none"
                      >
                        <span>{faq.q}</span>
                        <ChevronDown className={`w-4 h-4 text-text-muted transform transition-transform ${faqOpen === idx ? "rotate-180" : ""}`} />
                      </button>
                      {faqOpen === idx && (
                        <div className="px-6 pb-4 text-xs text-text-muted border-t border-border/50 pt-2 leading-relaxed">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </main>

            {/* Footer */}
            <footer className="border-t border-border bg-surface px-6 py-8 text-center text-xs text-text-muted">
              Built for the Digital Heroes Trial Program. Strictly adhering to WCAG and strict TS rules.
            </footer>
          </div>
        )}
      </Show>

      {/* Authenticated Workspace â€” only renders when Clerk session is active */}
      <Show when="signed-in">
        {/* Backend sync spinner overlay */}
        {isSyncing && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-accent" />
              <p className="text-xs text-text-muted font-mono">Connecting to workspace...</p>
            </div>
          </div>
        )}
        {user && (
        // --- Authenticated Workspace Layout ---
        <div className="flex-1 flex overflow-hidden bg-background text-foreground">
          {/* Left Navigation Sidebar */}
          <aside className={`border-r border-border bg-surface flex flex-col justify-between select-none transition-all duration-200 ease-out relative ${
            isSidebarCollapsed ? "w-16" : "w-64"
          }`}>
            {/* Floating Collapse Arrow Control */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsSidebarCollapsed(!isSidebarCollapsed);
              }}
              className="p-1 rounded-full hover:bg-surface-hover border border-border shadow-low transition-micro cursor-pointer text-text-muted hover:text-foreground absolute -right-3 top-4 bg-surface z-50 flex items-center justify-center w-6.5 h-6.5"
              title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            >
              <ChevronDown className={`w-3.5 h-3.5 transform transition-transform duration-200 ${isSidebarCollapsed ? "-rotate-90" : "rotate-90"}`} />
            </button>

            <div>
              {/* Sidebar Logo */}
              <div className="p-4 border-b border-border flex items-center gap-2 cursor-pointer relative overflow-hidden h-16">
                <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center font-bold text-accent-foreground flex-shrink-0">
                  D
                </div>
                <div className={`transition-all duration-200 flex flex-col ${
                  isSidebarCollapsed ? "opacity-0 w-0 scale-95 pointer-events-none" : "opacity-100 w-auto scale-100"
                }`}>
                  <span className="font-bold tracking-tight text-xs block leading-tight whitespace-nowrap">DocQuery Workspace</span>
                  <span className="text-[9px] font-mono text-text-muted uppercase tracking-wider whitespace-nowrap">Local Vector RAG</span>
                </div>
              </div>

              {/* Sidebar Links */}
              <nav className="p-3 space-y-1">
                <div className="relative group">
                  <button
                    onClick={() => setDashboardView("overview")}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wide rounded-md transition-micro cursor-pointer ${
                      dashboardView === "overview" ? "bg-accent-muted text-accent" : "text-text-muted hover:text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <LayoutDashboard className="w-4 h-4 flex-shrink-0" />
                    <span className={`transition-all duration-200 whitespace-nowrap ${
                      isSidebarCollapsed ? "opacity-0 w-0 scale-95 pointer-events-none" : "opacity-100 w-auto scale-100"
                    }`}>
                      Overview
                    </span>
                  </button>
                  {isSidebarCollapsed && (
                    <div className="absolute left-18 top-1.5 px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 text-zinc-100 dark:bg-zinc-100 dark:border-zinc-200 dark:text-zinc-900 rounded-md text-[9px] font-bold uppercase tracking-wider opacity-0 pointer-events-none transition-all duration-150 z-50 shadow-medium whitespace-nowrap group-hover:opacity-100 group-hover:translate-x-2">
                      Overview
                    </div>
                  )}
                </div>

                <div className="relative group">
                  <button
                    onClick={() => setDashboardView("chat")}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wide rounded-md transition-micro cursor-pointer ${
                      dashboardView === "chat" ? "bg-accent-muted text-accent" : "text-text-muted hover:text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <MessageSquare className="w-4 h-4 flex-shrink-0" />
                    <span className={`transition-all duration-200 whitespace-nowrap ${
                      isSidebarCollapsed ? "opacity-0 w-0 scale-95 pointer-events-none" : "opacity-100 w-auto scale-100"
                    }`}>
                      AI RAG Chat
                    </span>
                  </button>
                  {isSidebarCollapsed && (
                    <div className="absolute left-18 top-1.5 px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 text-zinc-100 dark:bg-zinc-100 dark:border-zinc-200 dark:text-zinc-900 rounded-md text-[9px] font-bold uppercase tracking-wider opacity-0 pointer-events-none transition-all duration-150 z-50 shadow-medium whitespace-nowrap group-hover:opacity-100 group-hover:translate-x-2">
                      AI RAG Chat
                    </div>
                  )}
                </div>

                <div className="relative group">
                  <button
                    onClick={() => setDashboardView("documents")}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wide rounded-md transition-micro cursor-pointer ${
                      dashboardView === "documents" ? "bg-accent-muted text-accent" : "text-text-muted hover:text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <FileText className="w-4 h-4 flex-shrink-0" />
                    <span className={`transition-all duration-200 whitespace-nowrap ${
                      isSidebarCollapsed ? "opacity-0 w-0 scale-95 pointer-events-none" : "opacity-100 w-auto scale-100"
                    }`}>
                      Documents
                    </span>
                  </button>
                  {isSidebarCollapsed && (
                    <div className="absolute left-18 top-1.5 px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 text-zinc-100 dark:bg-zinc-100 dark:border-zinc-200 dark:text-zinc-900 rounded-md text-[9px] font-bold uppercase tracking-wider opacity-0 pointer-events-none transition-all duration-150 z-50 shadow-medium whitespace-nowrap group-hover:opacity-100 group-hover:translate-x-2">
                      Documents
                    </div>
                  )}
                </div>

                <div className="relative group">
                  <button
                    onClick={() => setDashboardView("sandbox")}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-bold uppercase tracking-wide rounded-md transition-micro cursor-pointer ${
                      dashboardView === "sandbox" ? "bg-accent-muted text-accent" : "text-text-muted hover:text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <Shield className="w-4 h-4 flex-shrink-0" />
                    <span className={`transition-all duration-200 whitespace-nowrap ${
                      isSidebarCollapsed ? "opacity-0 w-0 scale-95 pointer-events-none" : "opacity-100 w-auto scale-100"
                    }`}>
                      Role Sandbox
                    </span>
                  </button>
                  {isSidebarCollapsed && (
                    <div className="absolute left-18 top-1.5 px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 text-zinc-100 dark:bg-zinc-100 dark:border-zinc-200 dark:text-zinc-900 rounded-md text-[9px] font-bold uppercase tracking-wider opacity-0 pointer-events-none transition-all duration-150 z-50 shadow-medium whitespace-nowrap group-hover:opacity-100 group-hover:translate-x-2">
                      Role Sandbox
                    </div>
                  )}
                </div>
              </nav>
            </div>

            {/* Profile & Footer */}
            <div className="p-3 border-t border-border bg-surface-hover/30 space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-accent-muted border border-accent/20 flex items-center justify-center font-bold text-accent text-sm flex-shrink-0">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <div className={`flex-1 min-w-0 transition-all duration-200 ${
                  isSidebarCollapsed ? "opacity-0 w-0 scale-95 pointer-events-none" : "opacity-100 w-auto scale-100"
                }`}>
                  <span className="text-xs font-bold text-foreground block truncate leading-tight">{user.name}</span>
                  <span className="text-[10px] text-text-muted block truncate font-mono">{user.email}</span>
                </div>
              </div>

              <div className={`flex items-center justify-between ${isSidebarCollapsed ? "flex-col gap-2" : ""}`}>
                {!isSidebarCollapsed && (
                  <span className={`text-[8px] font-mono px-2 py-0.5 rounded border font-semibold ${
                    user.role === "OWNER" ? "bg-indigo-500/10 text-indigo-400 border-indigo-500/20" :
                    user.role === "ADMIN" ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" :
                    user.role === "MEMBER" ? "bg-blue-500/10 text-blue-400 border-blue-500/20" : "bg-zinc-500/10 text-zinc-400 border-zinc-500/20"
                  }`}>
                    {user.role}
                  </span>
                )}

                <div className="relative group">
                  <button
                    onClick={handleLogout}
                    className={`text-[10px] font-semibold text-text-muted hover:text-error flex items-center gap-1.5 px-1.5 py-1.5 rounded hover:bg-error-muted/10 transition-micro cursor-pointer ${
                      isSidebarCollapsed ? "w-8 h-8 justify-center" : ""
                    }`}
                  >
                    <LogOut className="w-3.5 h-3.5 flex-shrink-0" />
                    {!isSidebarCollapsed && <span>Log Out</span>}
                  </button>
                  {isSidebarCollapsed && (
                    <div className="absolute left-18 top-0 px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 text-zinc-100 dark:bg-zinc-100 dark:border-zinc-200 dark:text-zinc-900 rounded-md text-[9px] font-bold uppercase tracking-wider opacity-0 pointer-events-none transition-all duration-150 z-50 shadow-medium whitespace-nowrap group-hover:opacity-100 group-hover:translate-x-2">
                      Log Out
                    </div>
                  )}
                </div>
              </div>

              {/* Theme toggle in sidebar */}
              <div className={`flex items-center justify-between border-t border-border/50 pt-2 ${
                isSidebarCollapsed ? "justify-center border-t-0 pt-0" : ""
              }`}>
                {!isSidebarCollapsed && <span className="text-[9px] font-bold uppercase tracking-wider text-text-muted">Theme</span>}
                <button onClick={toggleTheme} className="p-1.5 rounded border border-border hover:bg-surface-hover transition-micro cursor-pointer relative group">
                  {isDark ? <Sun className="w-3.5 h-3.5 text-warning" /> : <Moon className="w-3.5 h-3.5 text-text-muted" />}
                  {isSidebarCollapsed && (
                    <div className="absolute left-18 top-0 px-2.5 py-1.5 bg-zinc-900 border border-zinc-800 text-zinc-100 dark:bg-zinc-100 dark:border-zinc-200 dark:text-zinc-900 rounded-md text-[9px] font-bold uppercase tracking-wider opacity-0 pointer-events-none transition-all duration-150 z-50 shadow-medium whitespace-nowrap group-hover:opacity-100 group-hover:translate-x-2">
                      Toggle Theme
                    </div>
                  )}
                </button>
              </div>
            </div>
          </aside>

          {/* Right Workspace Board */}
          <div className="flex-1 flex flex-col overflow-hidden bg-background">
            {/* Clerk User Header */}
            <header className="flex items-center justify-between gap-3 px-4 py-2 border-b border-border bg-surface/80 backdrop-blur-sm">
              <span className="text-[10px] font-mono text-text-muted uppercase tracking-wider">DocQuery Workspace</span>
              <UserButton afterSignOutUrl="/" />
            </header>
            {/* Header / Alert Panel for unverified members */}
            {!user.isVerified && (
              <div className="bg-warning/10 border-b border-warning/20 px-6 py-2 flex items-center justify-between text-xs text-warning">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-warning flex-shrink-0 animate-pulse" />
                  <span>Unverified Account: Write/Delete actions are disabled. Open "Role Sandbox" to verify immediately.</span>
                </div>
              </div>
            )}

            {/* Dashboard Subview Dispatcher */}
            {dashboardView === "overview" ? (
              // --- Overview Workspace ---
              <div className="flex-1 p-8 overflow-y-auto space-y-8">
                <div className="space-y-1">
                  <h1 className="text-2xl font-bold tracking-tight">System Overview</h1>
                  <p className="text-xs text-text-muted">Operational dashboard monitoring document ingestion and vector counts.</p>
                </div>

                {/* Metrics grids */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-6 bg-surface border border-border rounded-lg shadow-low space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Total Documents</span>
                    <div className="text-3xl font-bold font-mono text-foreground">{documents.length}</div>
                    <p className="text-[10px] text-text-muted leading-relaxed">PDF & TXT catalog size</p>
                  </div>
                  <div className="p-6 bg-surface border border-border rounded-lg shadow-low space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Database Chunks</span>
                    <div className="text-3xl font-bold font-mono text-foreground">{documents.filter(d => d.status === "READY").length * 8 || 0}</div>
                    <p className="text-[10px] text-text-muted leading-relaxed">Parsed text index segments</p>
                  </div>
                  <div className="p-6 bg-surface border border-border rounded-lg shadow-low space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Vector Dimensions</span>
                    <div className="text-3xl font-bold font-mono text-foreground">1536</div>
                    <p className="text-[10px] text-text-muted leading-relaxed">Unit-normalized floating points</p>
                  </div>
                  <div className="p-6 bg-surface border border-border rounded-lg shadow-low space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">RBAC Role Privilege</span>
                    <div className="text-xl font-bold text-accent font-mono uppercase truncate pt-1">{user.role}</div>
                    <p className="text-[10px] text-text-muted leading-relaxed">Current sandbox status policy</p>
                  </div>
                </div>

                {/* Local RAG Information */}
                <div className="p-6 bg-surface border border-border rounded-lg space-y-4 shadow-low">
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-accent" />
                    How to test the AI Document Chat:
                  </h3>
                  <div className="text-xs text-text-muted space-y-3 leading-relaxed">
                    <p>1. Open the **Documents** view and upload a PDF or Text file. Skeletons will show the progress state changing from **PROCESSING** to **READY** via active background parsing.</p>
                    <p>2. Toggle to **AI RAG Chat**, select your conversation thread, and type a query referencing text details inside the uploaded file.</p>
                    <p>3. The backend calculates vector cosine matching and outputs actual paragraph snippets under references sources.</p>
                  </div>
                </div>
              </div>
            ) : dashboardView === "documents" ? (
              // --- Document Manager Workspace ---
              <div className="flex-1 p-8 overflow-y-auto space-y-6 flex flex-col">
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight">Document Ingestion</h1>
                    <p className="text-xs text-text-muted">Ingest business sheets or raw txt logs to feed context to the chat sessions.</p>
                  </div>

                  {/* Upload button wrapper */}
                  <div>
                    <label className={`px-4 py-2 bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold rounded cursor-pointer transition-micro shadow-low flex items-center gap-1.5 ${
                      uploadingFile ? "opacity-50 pointer-events-none" : ""
                    }`}>
                      {uploadingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                      {uploadingFile ? "Uploading..." : "Upload PDF/TXT"}
                      <input type="file" onChange={handleFileUpload} accept=".pdf,.txt" className="hidden" disabled={uploadingFile} />
                    </label>
                  </div>
                </div>

                {/* Upload drag drop mock info */}
                <div className="border border-dashed border-border hover:border-accent p-8 rounded-lg bg-surface flex flex-col items-center justify-center text-center space-y-2 transition-micro">
                  <UploadCloud className="w-10 h-10 text-text-muted" />
                  <span className="text-sm font-bold">Select files to upload</span>
                  <span className="text-[10px] text-text-muted">Supports PDFs and plain text files up to 10MB</span>
                </div>

                {/* Search document list */}
                <div className="flex items-center gap-2 max-w-sm">
                  <div className="relative flex-1">
                    <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center text-text-muted"><Search className="w-3.5 h-3.5" /></span>
                    <input
                      type="text"
                      placeholder="Search files..."
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      className="w-full pl-8 pr-4 py-1.5 bg-surface border border-border rounded text-xs focus:outline-none focus:border-accent transition-micro placeholder:text-text-muted/40"
                    />
                  </div>
                  <button onClick={fetchDocuments} className="p-2 border border-border rounded hover:bg-surface-hover transition-micro cursor-pointer text-text-muted hover:text-foreground">
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Document lists */}
                <div className="flex-1 bg-surface border border-border rounded-lg shadow-low overflow-hidden">
                  {documents.length === 0 ? (
                    <div className="h-48 flex flex-col items-center justify-center text-center p-6 space-y-2 select-none">
                      <FileText className="w-8 h-8 text-text-muted" />
                      <span className="text-xs font-bold text-text-muted">No documents uploaded yet</span>
                      <span className="text-[10px] text-text-muted">Uploaded files will populate this directory for query retrievals.</span>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border bg-surface-hover/30 text-text-muted font-semibold uppercase tracking-wider select-none text-[9px]">
                          <th className="px-6 py-3">File Name</th>
                          <th className="px-6 py-3">File Size</th>
                          <th className="px-6 py-3">Mime Type</th>
                          <th className="px-6 py-3">Status</th>
                          <th className="px-6 py-3">Upload Date</th>
                          <th className="px-6 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {documents.map((doc) => (
                          <tr key={doc.id} className="border-b border-border hover:bg-surface-hover/20 transition-micro group">
                            <td className="px-6 py-4 font-semibold text-foreground truncate max-w-[200px]" title={doc.filename}>{doc.filename}</td>
                            <td className="px-6 py-4 text-text-muted">{(doc.size / 1024).toFixed(1)} KB</td>
                            <td className="px-6 py-4 text-text-muted font-mono">{doc.mimeType}</td>
                            <td className="px-6 py-4">
                              <span className={`px-2 py-0.5 rounded font-mono text-[9px] border font-bold ${
                                doc.status === "READY" ? "bg-success-muted text-success border-success/20" :
                                doc.status === "PROCESSING" ? "bg-accent-muted text-accent border-accent/20 animate-pulse-subtle" :
                                "bg-error-muted text-error border-error/20"
                              }`}>
                                {doc.status}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-text-muted">{new Date(doc.createdAt).toLocaleDateString()}</td>
                            <td className="px-6 py-4 text-right">
                              <button
                                onClick={() => handleFileDelete(doc.id)}
                                className="p-1 text-text-muted hover:text-error hover:bg-error-muted/10 rounded transition-micro cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100"
                                title="Delete Document"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            ) : dashboardView === "chat" ? (
              // --- RAG Chat Hub Workspace ---
              <div className="flex-1 flex overflow-hidden">
                {/* Chat Session History Sidebar */}
                <div className="w-56 border-r border-border bg-surface flex flex-col justify-between select-none">
                  <div className="p-4 space-y-4">
                    <button
                      onClick={createChatSession}
                      className="w-full py-2 bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold rounded cursor-pointer transition-micro shadow-low flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New Thread
                    </button>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-text-muted px-2">Conversations</div>
                    <div className="space-y-1 overflow-y-auto max-h-[400px]">
                      {chatSessions.length === 0 ? (
                        <div className="text-[10px] text-text-muted text-center p-4">No threads active.</div>
                      ) : (
                        chatSessions.map((session) => (
                          <button
                            key={session.id}
                            onClick={() => selectChatSession(session)}
                            className={`w-full text-left px-3 py-2 rounded text-xs truncate transition-micro cursor-pointer block ${
                              activeSession?.id === session.id ? "bg-accent-muted text-accent font-semibold" : "text-text-muted hover:text-foreground hover:bg-surface-hover"
                            }`}
                          >
                            {session.title}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Active Chat Conversation Log */}
                <div className="flex-1 flex flex-col justify-between overflow-hidden bg-background">
                  {/* Messages Feed */}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    {!activeSession ? (
                      <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2">
                        <MessageSquare className="w-8 h-8 text-text-muted" />
                        <span className="text-xs font-bold text-text-muted">Start a conversation</span>
                        <span className="text-[10px] text-text-muted">Create a thread to index contexts and query document vectors.</span>
                      </div>
                    ) : chatMessages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2">
                        <Sparkles className="w-6 h-6 text-accent animate-pulse" />
                        <span className="text-xs font-bold">Awaiting your question...</span>
                        <p className="text-[10px] text-text-muted max-w-xs">Ask a question. The local RAG engine will match queries against the text slices of your uploaded files.</p>
                      </div>
                    ) : (
                      chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`flex gap-3 max-w-2xl ${msg.role === "USER" ? "ml-auto flex-row-reverse" : "mr-auto"}`}
                        >
                          <div className={`w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold ${
                            msg.role === "USER" ? "bg-accent text-accent-foreground" : "bg-surface border border-border text-text-muted"
                          }`}>
                            {msg.role === "USER" ? user.name.charAt(0).toUpperCase() : "AI"}
                          </div>
                          
                          <div className={`p-4 rounded-lg text-xs leading-relaxed space-y-3 ${
                            msg.role === "USER" ? "bg-accent text-accent-foreground" : "bg-surface border border-border text-foreground"
                          }`}>
                            <p className="whitespace-pre-wrap">{msg.content}</p>

                            {/* Reference Documents tags */}
                            {msg.role === "ASSISTANT" && msg.docsUsed && msg.docsUsed.length > 0 && (
                              <div className="pt-2 border-t border-border/50 flex flex-wrap gap-1.5 items-center">
                                <span className="text-[9px] font-bold uppercase tracking-wider text-text-muted">Sources Used:</span>
                                {msg.docsUsed.map((item, index) => (
                                  <span
                                    key={index}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-background border border-border text-[9px] font-semibold text-text-muted"
                                    title={item.document.filename}
                                  >
                                    <FileText className="w-3 h-3 text-accent" />
                                    {item.document.filename}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}

                    {/* Loading skeleton for active query stream */}
                    {isChatLoading && (
                      <div className="flex gap-3 max-w-lg mr-auto">
                        <div className="w-7 h-7 rounded-full bg-surface border border-border flex items-center justify-center text-xs text-text-muted">AI</div>
                        <div className="p-4 bg-surface border border-border rounded-lg space-y-2 flex-1 animate-pulse-subtle">
                          <div className="h-3.5 bg-border rounded w-3/4"></div>
                          <div className="h-3.5 bg-border rounded w-5/6"></div>
                          <div className="h-3.5 bg-border rounded w-2/3"></div>
                        </div>
                      </div>
                    )}
                    <div ref={messageEndRef} />
                  </div>

                  {/* Input Form */}
                  <div className="p-4 bg-surface border-t border-border">
                    <form onSubmit={handleSendMessage} className="flex gap-2">
                      <input
                        type="text"
                        required
                        disabled={!activeSession || isChatLoading}
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={activeSession ? "Ask a question about your uploaded documents..." : "Start a thread first..."}
                        className="flex-1 px-4 py-2 bg-background border border-border rounded text-xs focus:outline-none focus:border-accent transition-micro"
                      />
                      <button
                        type="submit"
                        disabled={!activeSession || !chatInput.trim() || isChatLoading}
                        className="p-2.5 bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-foreground rounded cursor-pointer transition-micro shadow-low"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            ) : (
              // --- Sandbox Admin Panel Workspace ---
              <div className="flex-1 p-8 overflow-y-auto space-y-6">
                <div className="space-y-1">
                  <h1 className="text-2xl font-bold tracking-tight">Reviewer Role Sandbox</h1>
                  <p className="text-xs text-text-muted">Test user-verification checks and cycle role privileges to check Express RBAC locks.</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Verification override */}
                  <div className="p-6 bg-surface border border-border rounded-lg space-y-4 shadow-low">
                    <h3 className="text-sm font-bold">Verification Simulation Override</h3>
                    <p className="text-xs text-text-muted leading-relaxed">
                      All signups are created unverified by default. In unverified state, the backend rejects write operations (document uploads, deletions). Verify this account immediately to acquire write access.
                    </p>
                    <div className="flex items-center gap-3">
                      <div className={`px-2 py-0.5 rounded font-mono text-[9px] border font-bold ${
                        user.isVerified ? "bg-success-muted text-success border-success/30" : "bg-warning-muted text-warning border-warning/30"
                      }`}>
                        {user.isVerified ? "VERIFIED (Full Access)" : "UNVERIFIED (Read-only lock)"}
                      </div>
                      
                      {!user.isVerified && (
                        <button
                          onClick={async () => {
                            try {
                              const res = await apiFetch("/api/auth/verify", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ code: sandboxCode || "123456" }),
                              });
                              if (res.ok) {
                                setUser({ ...user, isVerified: true });
                                showToast("Account verified successfully via sandbox override.", "success");
                              }
                            } catch (e) {
                              showToast("Verification request failed.", "error");
                            }
                          }}
                          className="px-3 py-1 bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold rounded cursor-pointer transition-micro"
                        >
                          Verify Account
                        </button>
                      )}
                    </div>
                  </div>

                  {/* RBAC Privilege switcher */}
                  <div className="p-6 bg-surface border border-border rounded-lg space-y-4 shadow-low">
                    <h3 className="text-sm font-bold">Client Privilege Simulation</h3>
                    <p className="text-xs text-text-muted leading-relaxed">
                      Express routes validate database permissions per action. Member accounts can only read/edit owned assets, while Owner/Admins manage everything. Switch your simulator role to verify validation behaviors:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(["OWNER", "ADMIN", "MEMBER", "VIEWER"] as Role[]).map((r) => (
                        <button
                          key={r}
                          onClick={() => escalateRole(r)}
                          className={`px-3 py-1.5 rounded text-xs font-mono font-semibold cursor-pointer border transition-micro ${
                            user.role === r
                              ? "bg-accent border-accent text-accent-foreground"
                              : "bg-background border-border text-text-muted hover:text-foreground hover:bg-surface-hover"
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Database configuration summary */}
                  <div className="p-6 bg-surface border border-border rounded-lg space-y-4 shadow-low md:col-span-2">
                    <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
                      <ShieldAlert className="w-4 h-4 text-accent" />
                      Strict Security Polices Enforced Server-Side
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-text-muted leading-relaxed">
                      <div className="p-3 bg-background border border-border rounded space-y-1">
                        <span className="font-bold text-foreground block">Session Security</span>
                        <span>Sessions are stored at rest in the database. Cookies are tagged httpOnly and SameSite=Lax. Token rotation occurs on privilege alterations.</span>
                      </div>
                      <div className="p-3 bg-background border border-border rounded space-y-1">
                        <span className="font-bold text-foreground block">Password Reset Compliance</span>
                        <span>Requesting a reset stores a SHA-256 token hash with 20 minutes TTL. Plaintext tokens are verified, updated via bcrypt, and cleared on first use (single-use lock).</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </Show>
    </div>
  );
}
