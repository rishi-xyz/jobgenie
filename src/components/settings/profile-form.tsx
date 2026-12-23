"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { updateProfileSettings } from "@/actions/user";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { describeField, FieldError } from "@/components/ui/field-error";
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
import { humanize } from "@/lib/utils";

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
          <CardDescription>Decides which insights and industry news you see.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="industry">Industry</Label>
            <Select
              value={watchedIndustry || undefined}
              onValueChange={(value) => {
                setValue("industry", value, { shouldDirty: true, shouldValidate: true });
                setSelectedIndustry(industries.find((i) => i.id === value) ?? null);
                // The specialisations belong to the industry, so the old one
                // is never valid for the new one.
                setValue("subIndustry", "", { shouldDirty: true });
              }}
            >
              <SelectTrigger id="industry" {...describeField("industry", errors.industry)}>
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
            <FieldError id="industry-error" message={errors.industry?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="subIndustry">Specialization</Label>
            <Select
              value={watchedSubIndustry || undefined}
              disabled={!selectedIndustry}
              onValueChange={(value) =>
                setValue("subIndustry", value, { shouldDirty: true, shouldValidate: true })
              }
            >
              <SelectTrigger id="subIndustry" {...describeField("subIndustry", errors.subIndustry)}>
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
            <FieldError id="subIndustry-error" message={errors.subIndustry?.message} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>About you</CardTitle>
          <CardDescription>Helps match you to postings.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="headline">Headline</Label>
            <Input
              id="headline"
              placeholder="Senior backend engineer, payments and platform"
              {...describeField("headline", errors.headline)}
              {...register("headline")}
            />
            <FieldError id="headline-error" message={errors.headline?.message} />
          </div>

          <div className="grid gap-5 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="experience">Years of experience</Label>
              <Input
                id="experience"
                type="number"
                min={0}
                max={50}
                {...describeField("experience", errors.experience)}
                {...register("experience")}
              />
              <FieldError id="experience-error" message={errors.experience?.message} />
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
            <Input
              id="location"
              placeholder="Bengaluru, India"
              {...describeField("location", errors.location)}
              {...register("location")}
            />
            <FieldError id="location-error" message={errors.location?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="bio">Professional bio</Label>
            <Textarea
              id="bio"
              className="h-28"
              placeholder="What you build, what you are good at, what you want next."
              {...describeField("bio", errors.bio)}
              {...register("bio")}
            />
            <p className="text-xs text-muted-foreground">Up to 500 characters.</p>
            <FieldError id="bio-error" message={errors.bio?.message} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What you are looking for</CardTitle>
          <CardDescription>
            Postings are scored against these, and your skill gaps are found from them.
          </CardDescription>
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
                inputMode="numeric"
                placeholder="120,000"
                {...describeField("salaryExpectation", errors.salaryExpectation)}
                {...register("salaryExpectation")}
              />
              <FieldError
                id="salaryExpectation-error"
                message={errors.salaryExpectation?.message}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="salaryCurrency">Currency</Label>
              <Input
                id="salaryCurrency"
                placeholder="USD"
                maxLength={3}
                className="uppercase"
                {...describeField("salaryCurrency", errors.salaryCurrency)}
                {...register("salaryCurrency")}
              />
              <FieldError id="salaryCurrency-error" message={errors.salaryCurrency?.message} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Stays in view: the form is three screens long on a phone. */}
      <div className="sticky bottom-20 z-10 flex items-center gap-3 rounded-xl border bg-card px-5 py-3 lg:bottom-4">
        <Button type="submit" disabled={saving || !isDirty}>
          {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {saving ? "Saving" : "Save changes"}
        </Button>
        {isDirty && !saving ? (
          <p className="text-sm text-muted-foreground">You have unsaved changes.</p>
        ) : null}
      </div>
    </form>
  );
}
