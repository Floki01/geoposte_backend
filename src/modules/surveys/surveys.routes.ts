import { Router } from "express";
import {
  createSurveyHandler,
  downloadSurveyGeoJsonHandler,
  getSurveyHandler,
  getSurveyPhotoHandler,
  listSurveysHandler,
} from "./surveys.controller.js";
import { receiveSurveyUpload } from "./surveys.upload.js";

export const surveysRouter = Router();

surveysRouter.get("/", listSurveysHandler);
surveysRouter.get("/:id", getSurveyHandler);
surveysRouter.get("/:id/geojson", downloadSurveyGeoJsonHandler);
surveysRouter.get("/:id/photos/:photoId", getSurveyPhotoHandler);
surveysRouter.post("/", receiveSurveyUpload, createSurveyHandler);
