"use client";

import MDEditor from "@uiw/react-md-editor";
import React from "react";

import { markdownPreviewOptions } from "@/lib/markdown";

/**
 * Renders a generated cover letter.
 *
 * `previewOptions` carries the rehype-sanitize pass. Without it this component
 * renders raw HTML out of model output, and the letter's own job description
 * is attacker-supplied text.
 */
const CoverLetterPreview = ({ content }: { content: string }) => {
  return (
    <div className="py-4">
      <MDEditor
        value={content}
        preview="preview"
        height={700}
        previewOptions={markdownPreviewOptions()}
      />
    </div>
  );
};

export default CoverLetterPreview;
