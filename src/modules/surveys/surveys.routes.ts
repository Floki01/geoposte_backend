import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import {
  createSurveyHandler,
  deleteSurveyHandler,
  downloadSurveyGeoJsonHandler,
  getSurveyHandler,
  getSurveyPhotoHandler,
  listSurveysHandler,
  updateSurveyHandler,
} from "./surveys.controller.js";
import { receiveSurveyUpload } from "./surveys.upload.js";

export const surveysRouter = Router();

surveysRouter.use(authenticate);

surveysRouter.get("/", listSurveysHandler);
surveysRouter.get("/:id", getSurveyHandler);
surveysRouter.patch("/:id", updateSurveyHandler);
surveysRouter.delete("/:id", deleteSurveyHandler);
surveysRouter.get("/:id/geojson", downloadSurveyGeoJsonHandler);
surveysRouter.get("/:id/photos/:photoId", getSurveyPhotoHandler);
surveysRouter.post("/", receiveSurveyUpload, createSurveyHandler);
