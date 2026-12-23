"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { describeField, FieldError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import useFetch from "@/hooks/use-fetch";
import { onboardingSchema } from "@/lib/schema";
import { updateProfile } from "@/actions/user";
import { z } from "zod";

type IndustryProps = {
  id: string;
  name: string;
  subIndustries: string[];
};

// The schema transforms `experience` (string -> number) and `skills`
// (string -> string[]), so the values the inputs hold are NOT the values the
// submit handler receives. react-hook-form models this with its third
// generic: useForm<Input, Context, Output>.
type OnboardingFormData = z.input<typeof onboardingSchema>;
type OnboardingSubmitData = z.output<typeof onboardingSchema>;

const OnboardingForm = ({ industries }: { industries: IndustryProps[] }) => {
  const router = useRouter();
  const [selectedIndustry, setSelectedIndustry] = useState<IndustryProps | null>(null);

  const {
    loading: updateLoading,
    fn: updateProfileFn,
    data: updateResult,
  } = useFetch(updateProfile);

  const {
    register,
    handleSubmit,
    formState: { errors },
    setValue,
  } = useForm<OnboardingFormData, unknown, OnboardingSubmitData>({
    resolver: zodResolver(onboardingSchema),
  });

  const onSubmit = async (values: OnboardingSubmitData) => {
    try {
      // industry and subIndustry are stored separately now; the composite
      // slug used as the IndustryInsight key is derived server-side.
      await updateProfileFn({
        industry: values.industry,
        subIndustry: values.subIndustry,
        experience: values.experience,
        bio: values.bio || null,
        skills: values.skills || [],
      });
    } catch (error) {
      console.error("Onboarding error:", error);
      toast.error("Failed to update profile");
    }
  };

  useEffect(() => {
    if (updateResult && !updateLoading) {
      toast.success("Profile saved");
      router.push("/dashboard");
    }
  }, [updateResult, updateLoading, router]);

  return (
    <Card>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
          <div className="space-y-2">
            <Label htmlFor="industry">Industry</Label>
            <Select
              onValueChange={(value) => {
                setValue("industry", value, { shouldValidate: true });
                setSelectedIndustry(industries.find((ind) => ind.id === value) ?? null);
                setValue("subIndustry", "");
              }}
            >
              <SelectTrigger id="industry" {...describeField("industry", errors.industry)}>
                <SelectValue placeholder="Select an industry" />
              </SelectTrigger>
              <SelectContent>
                {industries.map((ind) => (
                  <SelectItem key={ind.id} value={ind.id}>
                    {ind.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError id="industry-error" message={errors.industry?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="subIndustry">Specialization</Label>
            <Select
              // Remounted with the industry, so the old choice does not linger.
              key={selectedIndustry?.id ?? "none"}
              disabled={!selectedIndustry}
              onValueChange={(value) => setValue("subIndustry", value, { shouldValidate: true })}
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

          <div className="space-y-2">
            <Label htmlFor="experience">Years of experience</Label>
            <Input
              id="experience"
              type="number"
              inputMode="numeric"
              min="0"
              max="50"
              className="max-w-32"
              {...describeField("experience", errors.experience)}
              {...register("experience")}
            />
            <FieldError id="experience-error" message={errors.experience?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="skills">Skills</Label>
            <Input
              id="skills"
              placeholder="Python, SQL, project management"
              {...describeField("skills", errors.skills, "skills-hint")}
              {...register("skills")}
            />
            <p id="skills-hint" className="text-sm text-muted-foreground">
              Separate them with commas. Postings that mention them score higher.
            </p>
            <FieldError id="skills-error" message={errors.skills?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="bio">
              About you <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id="bio"
              placeholder="What you do now, and what you want next."
              className="min-h-28"
              {...describeField("bio", errors.bio, "bio-hint")}
              {...register("bio")}
            />
            <p id="bio-hint" className="text-sm text-muted-foreground">
              Up to 500 characters. Helps match you to postings.
            </p>
            <FieldError id="bio-error" message={errors.bio?.message} />
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={updateLoading}>
            {updateLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {updateLoading ? "Saving" : "Save and continue"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export default OnboardingForm;
