"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { updateProfileSettings } from "@/actions/user";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Seniority, WorkMode } from "@/generated/prisma/enums";
import useFetch from "@/hooks/use-fetch";
import {
  profileSettingsSchema,
  SENIORITY_VALUES,
  WORK_MODE_VALUES,
  type ProfileSettingsInput,
  type ProfileSettingsOutput,
} from "@/lib/schema";

type IndustryProps = {
  id: string;
  name: string;
  subIndustries: string[];
};

/** What the server already has, flattened into the form's string-shaped inputs. */
export type ProfileDefaults = {
  industry: string;
  subIndustry: string;
  headline: string;
  bio: string;
  location: string;
  experience: string;
  seniority: Seniority | "";
  workMode: WorkMode | "";
  skills: string;
  targetRoles: string;
  salaryExpectation: string;
  salaryCurrency: string;
};

/** "SYSTEM_DESIGN" -> "System design". */
function humanize(value: string) {
  const lower = value.toLowerCase().replace(/_/g, " ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** The Select components need a non-empty value, so "" is modelled explicitly. */
const UNSET = "__unset__";

export function ProfileForm({
  industries,
  defaults,
}: {
  industries: IndustryProps[];
  defaults: ProfileDefaults;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
    setValue,
    watch,
    reset,
  } = useForm<ProfileSettingsInput, unknown, ProfileSettingsOutput>({
    resolver: zodResolver(profileSettingsSchema),
    defaultValues: defaults,
  });

  const { loading: saving, fn: save, data: result } = useFetch(updateProfileSettings);

  const watchedIndustry = watch("industry");
  const watchedSubIndustry = watch("subIndustry");
  const watchedSeniority = watch("seniority");
  const watchedWorkMode = watch("workMode");

  const [selectedIndustry, setSelectedIndustry] = useState<IndustryProps | null>(
    () => industries.find((industry) => industry.id === defaults.industry) ?? null,
  );

  const onSubmit = async (values: ProfileSettingsOutput) => {
    await save({
      industry: values.industry,
      subIndustry: values.subIndustry,
      experience: values.experience,
      headline: values.headline,
      bio: values.bio,
      location: values.location,
      seniority: values.seniority,
      workMode: values.workMode,
      skills: values.skills,
      targetRoles: values.targetRoles,
      salaryExpectation: values.salaryExpectation,
      salaryCurrency: values.salaryCurrency,
    });
  };

  useEffect(() => {
    if (!result || saving) return;
    toast.success("Profile updated");
    // Re-baselines the dirty state so the save button goes quiet again
    // without a navigation or a full reload.
    reset(undefined, { keepValues: true });
  }, [result, saving, reset]);

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Field</CardTitle>
          <CardDescription>
            Drives your industry insights, job matches and generated documents.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="industry">Industry</Label>
            <Select
              value={watchedIndustry || undefined}
              onValueChange={(value) => {
                setValue("industry", value, { shouldDirty: true });
                setSelectedIndustry(industries.find((i) => i.id === value) ?? null);
                // The specialisations belong to the industry, so the old one
                // is never valid for the new one.
                setValue("subIndustry", "", { shouldDirty: true });
              }}
            >
              <SelectTrigger id="industry">
                <SelectValue placeholder="Select an industry" />
              </SelectTrigger>
              <SelectContent>
                {industries.map((industry) => (
                  <SelectItem key={industry.id} value={industry.id}>
                    {industry.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.industry ? (
              <p className="text-sm text-destructive">{errors.industry.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="subIndustry">Specialization</Label>
            <Select
              value={watchedSubIndustry || undefined}
              disabled={!selectedIndustry}
              onValueChange={(value) => setValue("subIndustry", value, { shouldDirty: true })}
            >
              <SelectTrigger id="subIndustry">
                <SelectValue
                  placeholder={
                    selectedIndustry ? "Select your specialization" : "Pick an industry first"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {selectedIndustry?.subIndustries.map((sub) => (
                  <SelectItem key={sub} value={sub}>
                    {sub}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.subIndustry ? (
              <p className="text-sm text-destructive">{errors.subIndustry.message}</p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>About you</CardTitle>
          <CardDescription>
            Grounds cover letters and resume feedback in facts rather than guesses.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="headline">Headline</Label>
            <Input
              id="headline"
              placeholder="Senior backend engineer, payments and platform"
              {...register("headline")}
            />
            {errors.headline ? (
              <p className="text-sm text-destructive">{errors.headline.message}</p>
            ) : null}
          </div>

          <div className="grid gap-5 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="experience">Years of experience</Label>
              <Input id="experience" type="number" min={0} max={50} {...register("experience")} />
              {errors.experience ? (
                <p className="text-sm text-destructive">{errors.experience.message}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="seniority">Seniority</Label>
              <Select
                value={watchedSeniority || UNSET}
                onValueChange={(value) =>
                  setValue("seniority", value === UNSET ? "" : (value as Seniority), {
                    shouldDirty: true,
                  })
                }
              >
                <SelectTrigger id="seniority">
                  <SelectValue placeholder="Not specified" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={UNSET}>Not specified</SelectItem>
                  {SENIORITY_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanize(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="workMode">Preferred work mode</Label>
              <Select
                value={watchedWorkMode || UNSET}
                onValueChange={(value) =>
                  setValue("workMode", value === UNSET ? "" : (value as WorkMode), {
                    shouldDirty: true,
                  })
                }
              >
                <SelectTrigger id="workMode">
                  <SelectValue placeholder="Not specified" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={UNSET}>Not specified</SelectItem>
                  {WORK_MODE_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanize(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="location">Location</Label>
            <Input id="location" placeholder="Bengaluru, India" {...register("location")} />
            {errors.location ? (
              <p className="text-sm text-destructive">{errors.location.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="bio">Professional bio</Label>
            <Textarea
              id="bio"
              className="h-28"
              placeholder="What you build, what you are good at, what you want next."
              {...register("bio")}
            />
            <p className="text-xs text-muted-foreground">Up to 500 characters.</p>
            {errors.bio ? <p className="text-sm text-destructive">{errors.bio.message}</p> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Targets</CardTitle>
          <CardDescription>Used to score job matches and find your skill gaps.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="skills">Skills</Label>
            <Input
              id="skills"
              placeholder="TypeScript, Postgres, Kubernetes"
              {...register("skills")}
            />
            <p className="text-xs text-muted-foreground">Comma separated.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="targetRoles">Target roles</Label>
            <Input
              id="targetRoles"
              placeholder="Staff Engineer, Platform Lead"
              {...register("targetRoles")}
            />
            <p className="text-xs text-muted-foreground">Comma separated.</p>
          </div>

          <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
            <div className="space-y-2">
              <Label htmlFor="salaryExpectation">Annual salary expectation</Label>
              <Input
                id="salaryExpectation"
                placeholder="2500000"
                {...register("salaryExpectation")}
              />
              {errors.salaryExpectation ? (
                <p className="text-sm text-destructive">{errors.salaryExpectation.message}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="salaryCurrency">Currency</Label>
              <Input
                id="salaryCurrency"
                placeholder="INR"
                maxLength={3}
                className="uppercase"
                {...register("salaryCurrency")}
              />
              {errors.salaryCurrency ? (
                <p className="text-sm text-destructive">{errors.salaryCurrency.message}</p>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saving || !isDirty}>
          {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {saving ? "Saving..." : "Save changes"}
        </Button>
        {isDirty && !saving ? (
          <p className="text-sm text-muted-foreground">You have unsaved changes.</p>
        ) : null}
      </div>
    </form>
  );
}
