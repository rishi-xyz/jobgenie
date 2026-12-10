"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, MessageSquareQuote, Save } from "lucide-react";
import { toast } from "sonner";
import MDEditor from "@uiw/react-md-editor";

import { markdownPreviewOptions } from "@/lib/markdown";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { saveResume } from "@/actions/resume";
import { AtsPanel } from "@/components/resume/ats-panel";
import { DownloadPdfButton } from "@/components/resume/download-pdf-button";
import { VersionHistory } from "@/components/resume/version-history";
import { auditResume } from "@/server/resume/ats";
import { EntryForm } from "./entry-form";
import useFetch from "@/hooks/use-fetch";
import { entriesToMarkdown, EntryProps } from "@/lib/helper";
import { resumeSchema } from "@/lib/schema";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";

// entrySchema has `current: z.boolean().default(false)`, so the input type
// makes `current` optional while the output type makes it required. The form
// holds input-shaped values; the submit handler receives output-shaped ones.
type ResumeFormData = z.input<typeof resumeSchema>;
type ResumeSubmitData = z.output<typeof resumeSchema>;

interface User {
  id: string;
  name: string | null;
  email: string;
}

export default function ResumeBuilder({
  resumeId,
  resumeTitle,
  initialContent,
  user,
}: {
  resumeId: string;
  resumeTitle: string;
  initialContent: string;
  user: User;
}) {
  const [activeTab, setActiveTab] = useState(initialContent.trim() ? "markdown" : "form");
  const [previewContent, setPreviewContent] = useState(initialContent);

  /**
   * Which half owns the text.
   *
   * The form rebuilds the whole document from its fields, so while it is in
   * charge it overwrites anything typed in the markdown editor. A resume that
   * already has content therefore opens in markdown mode — because the fields
   * start empty, and the previous version of this component ran that
   * regeneration on mount: opening a saved resume and pressing Save replaced
   * it with a document containing nothing but the user's name. That is also
   * the only way to work on a resume written anywhere else.
   */
  const [source, setSource] = useState<"form" | "markdown">(
    initialContent.trim() ? "markdown" : "form",
  );

  const { register, handleSubmit, watch, setValue } = useForm<
    ResumeFormData,
    unknown,
    ResumeSubmitData
  >({
    resolver: zodResolver(resumeSchema),
    defaultValues: {
      contactInfo: {
        email: "",
        mobile: "",
        linkedin: "",
        twitter: "",
      },
      summary: "",
      skills: "",
      experience: [],
      education: [],
      projects: [],
    },
  });

  const { loading: saving, fn: saveResumeFn } = useFetch(saveResume);

  const getFormData = useCallback(() => {
    const formData = watch();
    return {
      experience: (formData.experience || []).map((entry) => ({
        title: entry.title,
        organization: entry.organization,
        startDate: entry.startDate,
        endDate: entry.endDate,
        description: entry.description,
        current: entry.current,
      })) as EntryProps[],
      education: (formData.education || []).map((entry) => ({
        title: entry.title,
        organization: entry.organization,
        startDate: entry.startDate,
        endDate: entry.endDate,
        description: entry.description,
        current: entry.current,
      })) as EntryProps[],
      projects: (formData.projects || []).map((entry) => ({
        title: entry.title,
        organization: entry.organization,
        startDate: entry.startDate,
        endDate: entry.endDate,
        description: entry.description,
        current: entry.current,
      })) as EntryProps[],
      contactInfo: formData.contactInfo,
      summary: formData.summary || "",
      skills: formData.skills || "",
    };
  }, [watch]);

  const getMarkdownContent = useCallback((entries: EntryProps[], type: string) => {
    return entriesToMarkdown(entries, type);
  }, []);

  const getCombinedContent = useCallback(() => {
    const { experience, education, projects, contactInfo, summary, skills } = getFormData();
    const sections = [
      `## ${user.name}\n\n`,
      `### Contact Information\n\n`,
      `- Email: ${contactInfo.email}`,
      contactInfo.mobile ? `- Phone: ${contactInfo.mobile}` : "",
      contactInfo.linkedin ? `- LinkedIn: ${contactInfo.linkedin}` : "",
      contactInfo.twitter ? `- Twitter: ${contactInfo.twitter}` : "",
      "\n",
      summary ? `### Professional Summary\n\n${summary}\n\n` : "",
      skills ? `### Skills\n\n${skills}\n\n` : "",
      getMarkdownContent(experience, "Work Experience"),
      getMarkdownContent(education, "Education"),
      getMarkdownContent(projects, "Projects"),
    ].filter(Boolean);

    return sections.join("\n");
  }, [getMarkdownContent, getFormData, user.name]);

  const watchedFields = useMemo(
    () => ({
      experience: watch("experience"),
      education: watch("education"),
      projects: watch("projects"),
      contactInfo: watch("contactInfo"),
      summary: watch("summary"),
      skills: watch("skills"),
    }),
    [watch],
  );

  useEffect(() => {
    if (source !== "form") return;
    setPreviewContent(getCombinedContent());
  }, [getCombinedContent, watchedFields, source]);

  const onSubmit = async () => {
    try {
      // Whatever is in the preview, which is the form's output in form mode and
      // the user's own text in markdown mode.
      const content = source === "form" ? getCombinedContent() : previewContent;
      await saveResumeFn(content, resumeId);
      toast.success("Resume saved successfully!");
    } catch (error) {
      if (error instanceof Error) {
        toast.error(error.message || "Failed to save resume");
      } else {
        toast.error("Failed to save resume");
      }
    }
  };

  /**
   * The same audit the teardown page scores, run on every keystroke's worth of
   * markdown. Free, deterministic and client-side, so the number next to the
   * editor is the number the next page will show.
   */
  const audit = useMemo(() => auditResume(previewContent), [previewContent]);

  return (
    <div className="container mx-auto py-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{resumeTitle}</h1>
          <p className="text-muted-foreground text-sm">
            <Link href="/resume" className="hover:underline">
              All resumes
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <VersionHistory resumeId={resumeId} />
          <Button variant="outline" asChild>
            <Link href={`/resume/${resumeId}/roast`}>
              <MessageSquareQuote className="mr-2 h-4 w-4" />
              Score it
            </Link>
          </Button>
          {/* A real text PDF now: the old button exported a screenshot. */}
          <DownloadPdfButton content={previewContent} name={user.name} title={resumeTitle} />
          <Button onClick={handleSubmit(onSubmit)} disabled={saving}>
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            Save
          </Button>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(tab) => {
          setActiveTab(tab);
          // Switching to a tab that edits hands ownership to it, so the two
          // never fight over the document.
          if (tab === "form" || tab === "markdown") setSource(tab);
        }}
      >
        <TabsList>
          <TabsTrigger value="form">Build</TabsTrigger>
          <TabsTrigger value="markdown">Markdown</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
        </TabsList>
        <TabsContent value="form">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Contact Information</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Email</Label>
                    <Input {...register("contactInfo.email")} />
                  </div>
                  <div className="space-y-2">
                    <Label>Phone</Label>
                    <Input {...register("contactInfo.mobile")} />
                  </div>
                  <div className="space-y-2">
                    <Label>LinkedIn</Label>
                    <Input {...register("contactInfo.linkedin")} />
                  </div>
                  <div className="space-y-2">
                    <Label>Twitter</Label>
                    <Input {...register("contactInfo.twitter")} />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Professional Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <Textarea {...register("summary")} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Skills</CardTitle>
              </CardHeader>
              <CardContent>
                <Textarea {...register("skills")} />
              </CardContent>
            </Card>

            <EntryForm
              type="experience"
              entries={watch("experience")}
              onChange={(entries) => setValue("experience", entries)}
            />

            <EntryForm
              type="education"
              entries={watch("education")}
              onChange={(entries) => setValue("education", entries)}
            />

            <EntryForm
              type="projects"
              entries={watch("projects")}
              onChange={(entries) => setValue("projects", entries)}
            />
          </form>
        </TabsContent>
        <TabsContent value="markdown" className="space-y-4">
          {source === "form" ? (
            <p className="text-muted-foreground text-sm">
              The builder is rebuilding this document from its fields. Edit here and it becomes
              yours to keep.
            </p>
          ) : null}
          <div data-color-mode="light">
            <MDEditor
              value={previewContent}
              onChange={(value) => setPreviewContent(value ?? "")}
              height={640}
              preview="edit"
            />
          </div>
        </TabsContent>
        <TabsContent value="preview" className="space-y-4">
          <AtsPanel audit={audit} compact />
          <Card>
            <CardContent className="p-6">
              <div id="resume-preview" className="prose max-w-none">
                {/* Sanitised: previewContent includes AI-improved text. */}
                <MDEditor.Markdown
                  source={previewContent}
                  rehypePlugins={markdownPreviewOptions().rehypePlugins}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
