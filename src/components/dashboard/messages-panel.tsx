"use client";

import { useEffect, useState } from "react";
import { MessageSquare, Send } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { toast } from "sonner";

interface Conversation {
  id: string;
  customer: { id: string; name: string };
  provider: { id: string; name: string; businessName: string | null };
  service?: { title: string } | null;
  messages: { id: string; content: string; senderId: string; createdAt: string }[];
}

export function MessagesPanel({ currentUserId }: { currentUserId: string }) {
  const [convos, setConvos] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [thread, setThread] = useState<
    { id: string; content: string; senderId: string; sender: { name: string } }[]
  >([]);
  const [reply, setReply] = useState("");

  async function loadConvos() {
    const res = await fetch("/api/messages");
    if (res.ok) {
      const data = await res.json();
      const list = data.conversations || [];
      setConvos(list);
      if (list[0] && !activeId) {
        setActiveId(list[0].id);
      }
    }
  }

  async function loadThread(id: string) {
    const res = await fetch(`/api/messages?conversationId=${id}`);
    if (res.ok) {
      const data = await res.json();
      setThread(data.conversation?.messages || []);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadConvos();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!activeId) return;
    const t = setTimeout(() => {
      void loadThread(activeId);
    }, 0);
    return () => clearTimeout(t);
  }, [activeId]);

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !reply.trim()) return;
    const res = await fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: activeId, content: reply }),
    });
    if (!res.ok) {
      toast.error("Failed to send message");
      return;
    }
    setReply("");
    loadThread(activeId);
  }

  return (
    <Card className="py-0 gap-0 rounded-2xl border-border/80 shadow-xs overflow-hidden">
      <CardHeader className="border-b py-4">
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-primary" /> Messages
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0 grid grid-cols-1 md:grid-cols-3 min-h-[420px]">
        <div className="border-r divide-y">
          {convos.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No conversations yet.</p>
          ) : (
            convos.map((c) => {
              const other =
                c.customer.id === currentUserId
                  ? c.provider.businessName || c.provider.name
                  : c.customer.name;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveId(c.id)}
                  className={`w-full text-left p-4 flex items-center gap-3 hover:bg-muted/60 transition-colors ${
                    activeId === c.id ? "bg-muted" : ""
                  }`}
                >
                  <Avatar className="h-9 w-9">
                    <AvatarFallback>{other.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{other}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {c.service?.title || "Direct Conversation"}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="md:col-span-2 flex flex-col justify-between">
          <div className="p-4 space-y-3 max-h-[340px] overflow-y-auto">
            {thread.map((m) => {
              const mine = m.senderId === currentUserId;
              return (
                <div
                  key={m.id}
                  className={`flex ${mine ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`rounded-2xl px-4 py-2 text-sm max-w-[75%] ${
                      mine ? "bg-primary text-white" : "bg-muted"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              );
            })}
          </div>

          {activeId && (
            <form onSubmit={sendMessage} className="border-t p-3 flex gap-2">
              <Input
                placeholder="Type a message..."
                value={reply}
                onChange={(e) => setReply(e.target.value)}
              />
              <Button type="submit" size="icon">
                <Send className="h-4 w-4" />
              </Button>
            </form>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
